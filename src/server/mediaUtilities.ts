import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import PDFDocument from 'pdfkit';

const execFileAsync = promisify(execFile);
const GS_BIN = '/usr/bin/gs';
const CONVERT_BIN = '/usr/bin/convert';

export interface PdfCompressResult {
  buffer: Buffer;
  originalBytes: number;
  finalBytes: number;
  pageCount: number;
  targetKb: number;
  minKb?: number;
  targetMet: boolean;
  strategy: string;
}

export interface ImagesToPdfInput {
  buffer: Buffer;
  name: string;
  mimeType: string;
}

export interface ImagesToPdfResult {
  buffer: Buffer;
  originalBytes: number;
  finalBytes: number;
  pageCount: number;
  targetKb?: number;
  minKb?: number;
  targetMet: boolean;
  strategy: string;
}

function estimatePdfPages(buffer: Buffer): number {
  const raw = buffer.toString('latin1');
  const matches = raw.match(/\/Type\s*\/Page\b/g);
  return matches && matches.length > 0 ? matches.length : 1;
}

async function runGhostscriptCompress(
  inPdf: string,
  outPdf: string,
  dpi: number,
  jpegQuality: number,
  setting: '/ebook' | '/screen' | '/printer' = '/ebook'
): Promise<Buffer | null> {
  if (!fs.existsSync(GS_BIN)) return null;
  try {
    await execFileAsync(
      GS_BIN,
      [
        '-sDEVICE=pdfwrite',
        '-dCompatibilityLevel=1.4',
        `-dPDFSETTINGS=${setting}`,
        '-dNOPAUSE',
        '-dQUIET',
        '-dBATCH',
        '-dSAFER',
        '-dDetectDuplicateImages=true',
        '-dCompressFonts=true',
        '-dSubsetFonts=true',
        '-dDownsampleColorImages=true',
        '-dDownsampleGrayImages=true',
        '-dDownsampleMonoImages=true',
        '-dColorImageDownsampleType=/Bicubic',
        '-dGrayImageDownsampleType=/Bicubic',
        `-dColorImageResolution=${dpi}`,
        `-dGrayImageResolution=${dpi}`,
        `-dMonoImageResolution=${Math.max(dpi, 96)}`,
        '-dAutoFilterColorImages=false',
        '-dColorImageFilter=/DCTEncode',
        '-dAutoFilterGrayImages=false',
        '-dGrayImageFilter=/DCTEncode',
        `-dJPEGQ=${jpegQuality}`,
        `-sOutputFile=${outPdf}`,
        inPdf,
      ],
      { timeout: 18_000, maxBuffer: 4 * 1024 * 1024 }
    );
    const stat = await fs.promises.stat(outPdf).catch(() => null);
    if (!stat || stat.size < 100) return null;
    return await fs.promises.readFile(outPdf);
  } catch {
    return null;
  }
}

async function renderPdfPagesAsJpegs(
  inPdf: string,
  tmpDir: string,
  dpi: number,
  jpegQuality: number,
  maxPages = 25
): Promise<Buffer[]> {
  if (!fs.existsSync(GS_BIN)) return [];
  const pattern = path.join(tmpDir, `page_${dpi}_${jpegQuality}_%03d.jpg`);
  try {
    await execFileAsync(
      GS_BIN,
      [
        '-q',
        '-dNOPAUSE',
        '-dBATCH',
        '-dSAFER',
        '-sDEVICE=jpeg',
        `-dJPEGQ=${jpegQuality}`,
        `-r${dpi}`,
        '-dFirstPage=1',
        `-dLastPage=${maxPages}`,
        `-sOutputFile=${pattern}`,
        inPdf,
      ],
      { timeout: 20_000, maxBuffer: 4 * 1024 * 1024 }
    );
    const files = (await fs.promises.readdir(tmpDir))
      .filter((f) => f.startsWith(`page_${dpi}_${jpegQuality}_`) && f.endsWith('.jpg'))
      .sort();
    const out: Buffer[] = [];
    for (const f of files) {
      out.push(await fs.promises.readFile(path.join(tmpDir, f)));
    }
    return out;
  } catch {
    return [];
  }
}

async function packJpegsIntoPdfBuffer(jpegBuffers: Buffer[]): Promise<Buffer> {
  return new Promise<Buffer>((resolve, reject) => {
    const doc = new PDFDocument({
      autoFirstPage: false,
      compress: true,
      info: { Title: 'Xenosh Optimized PDF', Producer: 'Xenosh' },
    });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    for (const imgBuf of jpegBuffers) {
      // Fit cleanly onto standard A4 page (595.28 x 841.89 pt) with crisp 18pt margins
      doc.addPage({ size: 'A4', margin: 18 });
      try {
        doc.image(imgBuf, 18, 18, {
          fit: [595.28 - 36, 841.89 - 36],
          align: 'center',
          valign: 'center',
        });
      } catch {
        // Skip unreadable image frame safely
      }
    }

    doc.end();
  });
}

/**
 * Safely pads a PDF with harmless trailing comment lines ONLY if the user explicitly
 * requested a minimum KB floor (e.g., "100 se 200 KB ke beech") and the PDF is slightly below minKb.
 */
function padPdfToMinBytesIfNeeded(buffer: Buffer, minBytes: number, maxBytes: number): Buffer {
  if (buffer.length >= minBytes || minBytes >= maxBytes) return buffer;
  const target = Math.min(maxBytes - 512, Math.max(minBytes + 1024, Math.floor((minBytes + maxBytes) / 2)));
  const needed = target - buffer.length;
  if (needed <= 16) return buffer;

  const raw = buffer.toString('latin1');
  const eofIdx = raw.lastIndexOf('%%EOF');
  if (eofIdx === -1) return buffer;

  const line = '%' + '0'.repeat(76) + '\n';
  const linesCount = Math.floor(needed / line.length);
  if (linesCount <= 0) return buffer;
  const padding = Buffer.from('\n' + line.repeat(linesCount), 'latin1');

  const before = buffer.subarray(0, eofIdx);
  const after = buffer.subarray(eofIdx);
  return Buffer.concat([before, padding, after]);
}

/**
 * Compresses any uploaded or generated PDF to accurately satisfy a target KB ceiling
 * (and optional minimum KB floor) while preserving the highest possible visual readability.
 */
export async function compressPdfToTargetKb(
  pdfBuffer: Buffer,
  options: { targetKb: number; minKb?: number }
): Promise<PdfCompressResult> {
  const originalBytes = pdfBuffer.length;
  const pageCount = estimatePdfPages(pdfBuffer);
  const targetKb = Math.max(10, Math.min(25_000, Number(options.targetKb) || 200));
  const minKb =
    typeof options.minKb === 'number' && options.minKb > 0 && options.minKb < targetKb
      ? options.minKb
      : undefined;
  const targetBytes = Math.floor(targetKb * 1024);
  const minBytes = minKb ? Math.ceil(minKb * 1024) : 0;

  // Already strictly within requested range
  if (originalBytes <= targetBytes) {
    const finalBuf = minBytes > 0 ? padPdfToMinBytesIfNeeded(pdfBuffer, minBytes, targetBytes) : pdfBuffer;
    return {
      buffer: finalBuf,
      originalBytes,
      finalBytes: finalBuf.length,
      pageCount,
      targetKb,
      minKb,
      targetMet: finalBuf.length <= targetBytes && (!minBytes || finalBuf.length >= minBytes),
      strategy: originalBytes < finalBuf.length ? 'range-calibrated' : 'already-within-target',
    };
  }

  const tmpDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'xenosh-pdf-opt-'));
  const inPdf = path.join(tmpDir, 'input.pdf');
  try {
    await fs.promises.writeFile(inPdf, pdfBuffer);

    // Stage 1: Vector-preserving Ghostscript PDF optimization profiles (ordered highest quality -> most compact)
    const profiles: Array<{ dpi: number; q: number; setting: '/printer' | '/ebook' | '/screen'; label: string }> = [
      { dpi: 200, q: 82, setting: '/printer', label: 'gs-200dpi-q82' },
      { dpi: 150, q: 72, setting: '/ebook', label: 'gs-150dpi-q72' },
      { dpi: 120, q: 58, setting: '/ebook', label: 'gs-120dpi-q58' },
      { dpi: 96, q: 45, setting: '/screen', label: 'gs-96dpi-q45' },
      { dpi: 72, q: 35, setting: '/screen', label: 'gs-72dpi-q35' },
      { dpi: 60, q: 24, setting: '/screen', label: 'gs-60dpi-q24' },
      { dpi: 48, q: 16, setting: '/screen', label: 'gs-48dpi-q16' },
    ];

    let bestUnderTarget: { buf: Buffer; label: string } | null = null;
    let smallestOverall: { buf: Buffer; label: string } = { buf: pdfBuffer, label: 'original' };

    for (let i = 0; i < profiles.length; i++) {
      const p = profiles[i];
      const outPdf = path.join(tmpDir, `out_${i}.pdf`);
      const outBuf = await runGhostscriptCompress(inPdf, outPdf, p.dpi, p.q, p.setting);
      if (!outBuf) continue;

      if (outBuf.length < smallestOverall.buf.length) {
        smallestOverall = { buf: outBuf, label: p.label };
      }

      if (outBuf.length <= targetBytes) {
        // First profile under targetBytes has the HIGHEST visual clarity!
        bestUnderTarget = { buf: outBuf, label: p.label };
        break;
      }
    }

    // Stage 2: If vector PDF still exceeds tight target (e.g. heavy embedded fonts/scanned PDF needing <= 100 KB),
    // rasterize & repack cleanly with calibrated DPI & JPEG quality.
    if (!bestUnderTarget) {
      const rasterProfiles: Array<{ dpi: number; q: number; label: string }> = [
        { dpi: 110, q: 50, label: 'raster-110dpi-q50' },
        { dpi: 88, q: 36, label: 'raster-88dpi-q36' },
        { dpi: 72, q: 26, label: 'raster-72dpi-q26' },
        { dpi: 58, q: 18, label: 'raster-58dpi-q18' },
        { dpi: 45, q: 12, label: 'raster-45dpi-q12' },
      ];
      for (const rp of rasterProfiles) {
        const pageJpegs = await renderPdfPagesAsJpegs(inPdf, tmpDir, rp.dpi, rp.q, 25);
        if (pageJpegs.length === 0) continue;
        const repacked = await packJpegsIntoPdfBuffer(pageJpegs);
        if (repacked.length < smallestOverall.buf.length) {
          smallestOverall = { buf: repacked, label: rp.label };
        }
        if (repacked.length <= targetBytes) {
          bestUnderTarget = { buf: repacked, label: rp.label };
          break;
        }
      }
    }

    const chosen = bestUnderTarget || smallestOverall;
    let finalBuf = chosen.buf;
    if (minBytes > 0 && finalBuf.length < minBytes && finalBuf.length < targetBytes) {
      finalBuf = padPdfToMinBytesIfNeeded(finalBuf, minBytes, targetBytes);
    }

    return {
      buffer: finalBuf,
      originalBytes,
      finalBytes: finalBuf.length,
      pageCount,
      targetKb,
      minKb,
      targetMet: finalBuf.length <= targetBytes && (!minBytes || finalBuf.length >= minBytes),
      strategy: chosen.label,
    };
  } finally {
    await fs.promises.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}

async function normalizeImageToJpeg(
  imgBuffer: Buffer,
  tmpDir: string,
  index: number,
  maxDim: number,
  quality: number
): Promise<Buffer> {
  if (!fs.existsSync(CONVERT_BIN)) {
    return imgBuffer;
  }
  const inFile = path.join(tmpDir, `img_in_${index}`);
  const outFile = path.join(tmpDir, `img_out_${index}_${maxDim}_${quality}.jpg`);
  await fs.promises.writeFile(inFile, imgBuffer);
  await execFileAsync(
    CONVERT_BIN,
    [
      inFile,
      '-auto-orient',
      '-background',
      'white',
      '-alpha',
      'remove',
      '-alpha',
      'off',
      '-strip',
      '-resize',
      `${maxDim}x${maxDim}>`,
      '-quality',
      String(quality),
      `jpeg:${outFile}`,
    ],
    { timeout: 12_000, maxBuffer: 4 * 1024 * 1024 }
  );
  return await fs.promises.readFile(outFile);
}

/**
 * Converts 1 or more uploaded photos into a real downloadable PDF, optionally calibrating
 * resolution & JPEG quality via iterative search so the final PDF strictly meets targetKb.
 */
export async function convertImagesToTargetPdf(
  images: ImagesToPdfInput[],
  options: { targetKb?: number; minKb?: number } = {}
): Promise<ImagesToPdfResult> {
  const originalBytes = images.reduce((acc, i) => acc + i.buffer.length, 0);
  const targetKb =
    typeof options.targetKb === 'number' && options.targetKb > 0
      ? Math.max(15, Math.min(25_000, options.targetKb))
      : undefined;
  const minKb =
    targetKb && typeof options.minKb === 'number' && options.minKb > 0 && options.minKb < targetKb
      ? options.minKb
      : undefined;
  const targetBytes = targetKb ? Math.floor(targetKb * 1024) : undefined;
  const minBytes = minKb ? Math.ceil(minKb * 1024) : 0;

  const tmpDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'xenosh-img2pdf-'));
  try {
    const buildAt = async (maxDim: number, quality: number): Promise<Buffer> => {
      const processed: Buffer[] = [];
      for (let i = 0; i < images.length; i++) {
        processed.push(await normalizeImageToJpeg(images[i].buffer, tmpDir, i, maxDim, quality));
      }
      return await packJpegsIntoPdfBuffer(processed);
    };

    // No target KB requested -> crisp high-quality A4 PDF immediately
    if (!targetBytes) {
      const buf = await buildAt(1800, 88);
      return {
        buffer: buf,
        originalBytes,
        finalBytes: buf.length,
        pageCount: images.length,
        targetMet: true,
        strategy: 'high-quality-a4',
      };
    }

    // Try descending resolution bands with binary search on JPEG quality for highest sharpness <= targetBytes
    const dimSteps = [1800, 1400, 1080, 820, 620, 460, 340];
    let bestUnder: { buf: Buffer; label: string } | null = null;
    let smallest: { buf: Buffer; label: string } | null = null;

    for (const dim of dimSteps) {
      // Quick check at quality 86 first — if already fits, we're done at maximum crispness!
      const hiBuf = await buildAt(dim, 86);
      if (!smallest || hiBuf.length < smallest.buf.length) {
        smallest = { buf: hiBuf, label: `${dim}px-q86` };
      }
      if (hiBuf.length <= targetBytes) {
        bestUnder = { buf: hiBuf, label: `${dim}px-q86` };
        break;
      }

      // Check floor quality 18 for this resolution band
      const loBuf = await buildAt(dim, 18);
      if (loBuf.length < smallest.buf.length) {
        smallest = { buf: loBuf, label: `${dim}px-q18` };
      }
      if (loBuf.length > targetBytes) {
        continue; // Need smaller dimension band
      }

      // Binary search quality between 18 and 85 to find highest quality <= targetBytes!
      let low = 18;
      let high = 85;
      bestUnder = { buf: loBuf, label: `${dim}px-q18` };
      for (let step = 0; step < 5; step++) {
        const mid = Math.floor((low + high) / 2);
        if (mid === low || mid === high) break;
        const midBuf = await buildAt(dim, mid);
        if (midBuf.length <= targetBytes) {
          bestUnder = { buf: midBuf, label: `${dim}px-q${mid}` };
          low = mid;
        } else {
          high = mid;
        }
      }
      break;
    }

    const chosen = bestUnder || smallest!;
    let finalBuf = chosen.buf;
    if (minBytes > 0 && finalBuf.length < minBytes && finalBuf.length < targetBytes) {
      finalBuf = padPdfToMinBytesIfNeeded(finalBuf, minBytes, targetBytes);
    }

    return {
      buffer: finalBuf,
      originalBytes,
      finalBytes: finalBuf.length,
      pageCount: images.length,
      targetKb,
      minKb,
      targetMet: finalBuf.length <= targetBytes && (!minBytes || finalBuf.length >= minBytes),
      strategy: chosen.label,
    };
  } finally {
    await fs.promises.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}

export interface PdfRenderedPageImage {
  pageNumber: number;
  filename: string;
  mimeType: string;
  buffer: Buffer;
}

/**
 * Renders pages of a PDF into crisp PNG or JPEG images using Ghostscript.
 */
export async function convertPdfToImages(
  pdfBuffer: Buffer,
  options: {
    format?: 'png' | 'jpeg';
    dpi?: number;
    maxPages?: number;
    baseName?: string;
  } = {}
): Promise<{ pages: PdfRenderedPageImage[]; totalPages: number }> {
  if (!fs.existsSync(GS_BIN)) {
    throw new Error('PDF rendering engine (Ghostscript) is unavailable on this server.');
  }

  const format = options.format === 'jpeg' ? 'jpeg' : 'png';
  const dpi = Math.max(72, Math.min(240, Number(options.dpi) || 150));
  const maxPages = Math.max(1, Math.min(12, Number(options.maxPages) || 10));
  const totalPages = estimatePdfPages(pdfBuffer);
  const safeBase =
    String(options.baseName || 'document')
      .replace(/\.pdf$/i, '')
      .replace(/[^a-zA-Z0-9_\-]/g, '_')
      .slice(0, 40) || 'document';

  const tmpDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'xenosh-pdf2img-'));
  const inPdf = path.join(tmpDir, 'input.pdf');
  const ext = format === 'jpeg' ? 'jpg' : 'png';
  const device = format === 'jpeg' ? 'jpeg' : 'png16m';
  const mimeType = format === 'jpeg' ? 'image/jpeg' : 'image/png';
  const pattern = path.join(tmpDir, `page_%03d.${ext}`);

  try {
    await fs.promises.writeFile(inPdf, pdfBuffer);
    const gsArgs = [
      '-q',
      '-dNOPAUSE',
      '-dBATCH',
      '-dSAFER',
      `-sDEVICE=${device}`,
      `-r${dpi}`,
      '-dTextAlphaBits=4',
      '-dGraphicsAlphaBits=4',
      '-dFirstPage=1',
      `-dLastPage=${maxPages}`,
      ...(format === 'jpeg' ? ['-dJPEGQ=90'] : []),
      `-sOutputFile=${pattern}`,
      inPdf,
    ];

    await execFileAsync(GS_BIN, gsArgs, { timeout: 25_000, maxBuffer: 8 * 1024 * 1024 });

    const files = (await fs.promises.readdir(tmpDir))
      .filter((f) => f.startsWith('page_') && f.endsWith(`.${ext}`))
      .sort();

    if (files.length === 0) {
      throw new Error('Could not render any pages from this PDF.');
    }

    const pages: PdfRenderedPageImage[] = [];
    for (let i = 0; i < files.length; i++) {
      const buf = await fs.promises.readFile(path.join(tmpDir, files[i]));
      pages.push({
        pageNumber: i + 1,
        filename: files.length === 1 ? `${safeBase}.${ext}` : `${safeBase}_page_${i + 1}.${ext}`,
        mimeType,
        buffer: buf,
      });
    }

    return { pages, totalPages: Math.max(totalPages, pages.length) };
  } finally {
    await fs.promises.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}

function escapeHtmlText(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

async function extractPdfTextPagesViaGs(pdfBuffer: Buffer): Promise<string[]> {
  if (!fs.existsSync(GS_BIN)) return [];
  const tmpDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'xenosh-pdf2txt-'));
  const inPdf = path.join(tmpDir, 'input.pdf');
  const outTxt = path.join(tmpDir, 'output.txt');
  try {
    await fs.promises.writeFile(inPdf, pdfBuffer);
    await execFileAsync(
      GS_BIN,
      [
        '-q',
        '-dNOPAUSE',
        '-dBATCH',
        '-dSAFER',
        '-sDEVICE=txtwrite',
        `-sOutputFile=${outTxt}`,
        inPdf,
      ],
      { timeout: 20_000, maxBuffer: 8 * 1024 * 1024 }
    );
    const raw = await fs.promises.readFile(outTxt, 'utf8').catch(() => '');
    if (!raw.trim()) return [];
    const pages = raw
      .split('\f')
      .map((p) => p.replace(/\r\n/g, '\n').trim())
      .filter((p) => p.length > 0);
    return pages;
  } catch {
    return [];
  } finally {
    await fs.promises.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}

/**
 * Converts a PDF into clean standalone HTML, TXT, Markdown, or JSON.
 * For scanned/image-only PDFs targeting HTML, embeds crisp rendered page images automatically!
 */
export async function convertPdfToDocumentFormat(
  pdfBuffer: Buffer,
  options: {
    targetFormat: 'html' | 'txt' | 'md' | 'json';
    originalName?: string;
    extractedTextHint?: string;
  }
): Promise<{
  filename: string;
  mimeType: string;
  buffer: Buffer;
  pageCount: number;
  summary: string;
}> {
  const safeBase =
    String(options.originalName || 'document')
      .replace(/\.pdf$/i, '')
      .replace(/[^a-zA-Z0-9_\-\s]/g, '')
      .trim()
      .replace(/\s+/g, '-')
      .slice(0, 48) || 'document';
  const titleText = String(options.originalName || 'Converted Document').replace(/\.pdf$/i, '');

  let pages = await extractPdfTextPagesViaGs(pdfBuffer);
  if (pages.length === 0 && options.extractedTextHint?.trim()) {
    pages = [options.extractedTextHint.trim()];
  }
  const pageCount = Math.max(estimatePdfPages(pdfBuffer), pages.length);

  if (options.targetFormat === 'txt') {
    const body =
      pages.length > 0
        ? pages.map((p, idx) => `--- Page ${idx + 1} ---\n${p}`).join('\n\n')
        : '(No selectable text found in this PDF. Try converting to PNG/JPG or HTML.)';
    return {
      filename: `${safeBase}.txt`,
      mimeType: 'text/plain; charset=utf-8',
      buffer: Buffer.from(body, 'utf8'),
      pageCount,
      summary: `${pageCount} page${pageCount === 1 ? '' : 's'} · Plain Text (.txt)`,
    };
  }

  if (options.targetFormat === 'md') {
    const body =
      pages.length > 0
        ? `# ${titleText}\n\n` + pages.map((p, idx) => `## Page ${idx + 1}\n\n${p}`).join('\n\n---\n\n')
        : `# ${titleText}\n\n_(No selectable text found in this PDF.)_`;
    return {
      filename: `${safeBase}.md`,
      mimeType: 'text/markdown; charset=utf-8',
      buffer: Buffer.from(body, 'utf8'),
      pageCount,
      summary: `${pageCount} page${pageCount === 1 ? '' : 's'} · Markdown (.md)`,
    };
  }

  if (options.targetFormat === 'json') {
    const payload = {
      title: titleText,
      sourceFilename: options.originalName || `${safeBase}.pdf`,
      pageCount,
      pages: pages.map((text, idx) => ({
        page: idx + 1,
        text,
        lines: text
          .split('\n')
          .map((l) => l.trim())
          .filter(Boolean),
      })),
    };
    return {
      filename: `${safeBase}.json`,
      mimeType: 'application/json; charset=utf-8',
      buffer: Buffer.from(JSON.stringify(payload, null, 2), 'utf8'),
      pageCount,
      summary: `${pageCount} page${pageCount === 1 ? '' : 's'} · Structured JSON`,
    };
  }

  // HTML conversion: rich semantic layout, with automatic image fallback for scanned PDFs!
  const totalTextLen = pages.reduce((acc, p) => acc + p.replace(/\s+/g, '').length, 0);
  let sectionsHtml = '';

  if (totalTextLen < 40) {
    // Scanned or image-based PDF -> render pages as crisp embedded JPEGs inside responsive HTML
    const rendered = await convertPdfToImages(pdfBuffer, {
      format: 'jpeg',
      dpi: 135,
      maxPages: 10,
      baseName: safeBase,
    });
    sectionsHtml = rendered.pages
      .map(
        (pg) => `    <section class="page page-image">
      <div class="page-label">Page ${pg.pageNumber}</div>
      <img src="data:image/jpeg;base64,${pg.buffer.toString('base64')}" alt="Page ${pg.pageNumber}" />
    </section>`
      )
      .join('\n');
  } else {
    sectionsHtml = pages
      .map((pageText, idx) => {
        const blocks = pageText
          .split(/\n{2,}/)
          .map((b) => b.trim())
          .filter(Boolean)
          .map((block) => {
            const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);
            if (lines.length === 1 && lines[0].length <= 80 && !/[.,;!?]$/.test(lines[0])) {
              return `      <h2>${escapeHtmlText(lines[0])}</h2>`;
            }
            return `      <p>${lines.map(escapeHtmlText).join('<br />')}</p>`;
          })
          .join('\n');
        return `    <section class="page">
      <div class="page-label">Page ${idx + 1}</div>
${blocks}
    </section>`;
      })
      .join('\n');
  }

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtmlText(titleText)}</title>
  <style>
    :root { color-scheme: light dark; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 28px 16px 48px;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, sans-serif;
      line-height: 1.68;
      background: #f4f6f9;
      color: #18181b;
    }
    @media (prefers-color-scheme: dark) {
      body { background: #090d16; color: #f4f4f5; }
      .page { background: #111827 !important; border-color: rgba(255,255,255,0.10) !important; }
      .page-label { color: #94a3b8 !important; }
    }
    main { max-width: 860px; margin: 0 auto; display: flex; flex-direction: column; gap: 20px; }
    header { padding: 4px 4px 8px; }
    header h1 { margin: 0; font-size: 1.5rem; letter-spacing: -0.02em; }
    header .meta { margin-top: 4px; font-size: 0.85rem; opacity: 0.68; }
    .page {
      background: #ffffff;
      border: 1px solid rgba(15, 23, 42, 0.08);
      border-radius: 16px;
      padding: 24px 28px;
      box-shadow: 0 10px 30px -14px rgba(15, 23, 42, 0.14);
    }
    .page-label {
      font-size: 0.72rem;
      font-weight: 700;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: #64748b;
      margin-bottom: 12px;
    }
    .page h2 { margin: 14px 0 6px; font-size: 1.12rem; }
    .page p { margin: 8px 0; white-space: pre-wrap; word-break: break-word; }
    .page-image img { width: 100%; height: auto; border-radius: 10px; display: block; }
  </style>
</head>
<body>
  <main>
    <header>
      <h1>${escapeHtmlText(titleText)}</h1>
      <div class="meta">${pageCount} page${pageCount === 1 ? '' : 's'} · Converted from PDF</div>
    </header>
${sectionsHtml}
  </main>
</body>
</html>`;

  return {
    filename: `${safeBase}.html`,
    mimeType: 'text/html; charset=utf-8',
    buffer: Buffer.from(html, 'utf8'),
    pageCount,
    summary: `${pageCount} page${pageCount === 1 ? '' : 's'} · Responsive HTML`,
  };
}

/**
 * Converts plain text, Markdown, HTML, CSV, or JSON into a clean downloadable PDF document.
 */
export async function convertTextContentToPdf(
  rawText: string,
  options: { title?: string; isHtml?: boolean; targetKb?: number; minKb?: number } = {}
): Promise<Buffer> {
  let cleanText = String(rawText || '');
  if (options.isHtml) {
    cleanText = cleanText
      .replace(/<style[\s\S]*?<\/style>/gi, '')
      .replace(/<script[\s\S]*?<\/script>/gi, '')
      .replace(/<(br|\/p|\/div|\/h[1-6]|\/li|\/tr)[^>]*>/gi, '\n')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;/gi, ' ')
      .replace(/&amp;/gi, '&')
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>')
      .replace(/&quot;/gi, '"')
      .replace(/[ \t]{2,}/g, ' ')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  const baseBuffer = await new Promise<Buffer>((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margin: 48,
      compress: true,
      info: { Title: options.title || 'Converted Document', Producer: 'Xenosh' },
    });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    if (options.title) {
      doc.font('Helvetica-Bold').fontSize(17).fillColor('#111827').text(options.title, { align: 'left' });
      doc.moveDown(0.75);
    }

    doc
      .font('Helvetica')
      .fontSize(11)
      .fillColor('#1f2937')
      .text(cleanText || '(Empty document)', { lineGap: 4 });
    doc.end();
  });

  if (options.targetKb && options.targetKb >= 10) {
    const compressed = await compressPdfToTargetKb(baseBuffer, {
      targetKb: options.targetKb,
      minKb: options.minKb,
    });
    return compressed.buffer;
  }

  return baseBuffer;
}
