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
