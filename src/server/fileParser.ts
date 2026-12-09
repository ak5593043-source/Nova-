import zlib from 'node:zlib';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import mammoth from 'mammoth';
import * as XLSX from 'xlsx';
import JSZip from 'jszip';
import yaml from 'yaml';
import { toFile } from 'groq-sdk';
import { getGeminiClient, getGroqClient } from './groq.ts';

const execFileAsync = promisify(execFile);

function hasPdfMagicHeader(buffer: Buffer): boolean {
  if (!buffer || buffer.length < 5) return false;
  const head = buffer.subarray(0, Math.min(1024, buffer.length)).toString('latin1');
  return head.includes('%PDF-');
}

async function extractPdfTextWithGhostscript(buffer: Buffer): Promise<string> {
  if (!fs.existsSync('/usr/bin/gs')) return '';
  const tmpDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'xenosh-pdf-txt-'));
  const inPdf = path.join(tmpDir, 'input.pdf');
  const outTxt = path.join(tmpDir, 'output.txt');
  try {
    await fs.promises.writeFile(inPdf, buffer);
    await execFileAsync(
      '/usr/bin/gs',
      [
        '-q',
        '-dNOPAUSE',
        '-dBATCH',
        '-dSAFER',
        '-sDEVICE=txtwrite',
        '-dTextFormat=3',
        '-dFirstPage=1',
        '-dLastPage=40',
        `-sOutputFile=${outTxt}`,
        inPdf,
      ],
      { timeout: 10_000, maxBuffer: 4 * 1024 * 1024 }
    );
    const raw = await fs.promises.readFile(outTxt, 'utf8').catch(() => '');
    return raw.replace(/\r\n/g, '\n').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, 80_000);
  } catch {
    return '';
  } finally {
    await fs.promises.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}

function decodePdfLiteralString(raw: string): string {
  return raw
    .replace(/\\n/g, '\n')
    .replace(/\\r/g, '\r')
    .replace(/\\t/g, '\t')
    .replace(/\\b/g, '\b')
    .replace(/\\f/g, '\f')
    .replace(/\\\(/g, '(')
    .replace(/\\\)/g, ')')
    .replace(/\\\\/g, '\\')
    .replace(/\\([0-7]{1,3})/g, (_m, oct) => String.fromCharCode(parseInt(oct, 8)));
}

function extractTextFromPdfContentStream(content: string): string {
  const chunks: string[] = [];
  const btBlocks = content.match(/BT[\s\S]*?ET/g) || [];
  for (const block of btBlocks) {
    // Match both (text) Tj and [(text) -10 (more)] TJ operators
    const tjRegex = /\((?:\\.|[^\\)])*\)\s*Tj|\[([\s\S]*?)\]\s*TJ/g;
    let m: RegExpExecArray | null;
    while ((m = tjRegex.exec(block)) !== null) {
      if (m[1] !== undefined) {
        const inner = m[1];
        const strRegex = /\((?:\\.|[^\\)])*\)/g;
        let sm: RegExpExecArray | null;
        let line = '';
        while ((sm = strRegex.exec(inner)) !== null) {
          line += decodePdfLiteralString(sm[0].slice(1, -1));
        }
        if (line.trim()) chunks.push(line);
      } else {
        const lit = m[0].replace(/\s*Tj$/, '');
        const decoded = decodePdfLiteralString(lit.slice(1, -1));
        if (decoded.trim()) chunks.push(decoded);
      }
    }
  }
  return chunks.join(' ').replace(/\s+/g, ' ').trim();
}

function extractPdfTextLightweight(buffer: Buffer): { text: string; numPages: number } {
  const raw = buffer.toString('latin1');
  const pageMatches = raw.match(/\/Type\s*\/Page\b/g);
  const numPages = pageMatches ? pageMatches.length : 1;
  const extractedParts: string[] = [];

  let cursor = 0;
  while (cursor < buffer.length) {
    const streamIdx = buffer.indexOf('stream', cursor, 'latin1');
    if (streamIdx === -1) break;
    let dataStart = streamIdx + 6;
    if (buffer[dataStart] === 0x0d && buffer[dataStart + 1] === 0x0a) dataStart += 2;
    else if (buffer[dataStart] === 0x0a || buffer[dataStart] === 0x0d) dataStart += 1;

    const endIdx = buffer.indexOf('endstream', dataStart, 'latin1');
    if (endIdx === -1) break;

    const dictHeader = buffer.subarray(Math.max(0, streamIdx - 320), streamIdx).toString('latin1');
    const slice = buffer.subarray(dataStart, endIdx);

    let decodedContent = '';
    if (/\/FlateDecode\b/.test(dictHeader)) {
      try {
        decodedContent = zlib.inflateSync(slice).toString('latin1');
      } catch {
        try {
          decodedContent = zlib.inflateRawSync(slice).toString('latin1');
        } catch {
          decodedContent = '';
        }
      }
    } else if (!/\/DCTDecode|\/JPXDecode|\/CCITTFaxDecode/.test(dictHeader)) {
      decodedContent = slice.toString('latin1');
    }

    if (decodedContent && decodedContent.includes('BT')) {
      const part = extractTextFromPdfContentStream(decodedContent);
      if (part) extractedParts.push(part);
    }

    cursor = endIdx + 9;
  }

  const combined = extractedParts
    .join('\n\n')
    .replace(/[^\x09\x0A\x0D\x20-\x7E\u00A0-\u024F\u0900-\u097F]/g, '')
    .trim();

  return { text: combined, numPages };
}

export interface ParsedDocument {
  name: string;
  type: string;
  text: string;
  size: number;
  category: 'document' | 'spreadsheet' | 'presentation' | 'data' | 'image' | 'audio' | 'video' | 'archive' | 'code' | 'other';
  isImage?: boolean;
  base64Data?: string;
  metadata?: Record<string, any>;
}

// Security limits
const MAX_UPLOAD_BYTES = 25 * 1024 * 1024; // 25MB
const MAX_ZIP_FILES = 80;
const MAX_ZIP_UNCOMPRESSED_BYTES = 25 * 1024 * 1024; // 25MB
const MAX_PREVIEW_TABLE_ROWS = 40;

/**
 * Universal file parser supporting documents, spreadsheets, presentations, data,
 * images, audio (with neural speech-to-text), video, archives, and code files.
 */
export async function parseDocumentBuffer(
  buffer: Buffer,
  filename: string,
  mimetype: string
): Promise<ParsedDocument> {
  const size = buffer.length;
  if (size === 0) {
    throw new Error(`File "${filename}" is empty.`);
  }
  if (size > MAX_UPLOAD_BYTES) {
    throw new Error(`File "${filename}" exceeds the 25MB security upload limit.`);
  }
  const lowerName = filename.toLowerCase();
  const ext = lowerName.split('.').pop() || '';

  // 1. IMAGES
  if (
    mimetype.startsWith('image/') ||
    ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'tiff', 'tif', 'svg'].includes(ext)
  ) {
    const safeMime = mimetype && mimetype.startsWith('image/') ? mimetype : `image/${ext === 'svg' ? 'svg+xml' : ext}`;
    const base64Data = `data:${safeMime};base64,${buffer.toString('base64')}`;
    return {
      name: filename,
      type: safeMime,
      category: 'image',
      text: `[Attached Image: ${filename} (${(size / 1024).toFixed(1)} KB, format: ${ext.toUpperCase()})]`,
      size,
      isImage: true,
      base64Data,
      metadata: { extension: ext, sizeInBytes: size },
    };
  }

  // 2. AUDIO (MP3, WAV, M4A, AAC, OGG, FLAC) -> Transcribe via Gemini, fallback to Groq Whisper
  if (
    mimetype.startsWith('audio/') ||
    ['mp3', 'wav', 'm4a', 'aac', 'ogg', 'flac', 'weba'].includes(ext)
  ) {
    const audioMime = mimetype && mimetype.startsWith('audio/') ? mimetype : `audio/${ext === 'mp3' ? 'mpeg' : ext}`;
    let transcript = '';
    let transcriptionStatus = 'Pending transcription';

    try {
      const gemini = getGeminiClient();
      if (gemini) {
        const audioPart = {
          inlineData: {
            mimeType: audioMime,
            data: buffer.toString('base64'),
          },
        };
        const response = await gemini.models.generateContent({
          model: 'gemini-3.5-transcribe',
          contents: {
            parts: [
              audioPart,
              { text: 'Transcribe this audio verbatim in its original spoken language (Hindi, English, or Hinglish). Do not add commentary.' },
            ],
          },
        });
        transcript = response.text?.trim() || '';
        transcriptionStatus = transcript ? 'Transcribed via Gemini' : 'No speech detected in audio';
      }
    } catch (err: any) {
      console.warn('Gemini audio transcription failed, trying Groq Whisper:', err.message);
    }

    if (!transcript) {
      try {
        const groq = getGroqClient();
        if (groq) {
          const audioFile = await toFile(buffer, filename || `audio.${ext || 'mp3'}`, { type: audioMime });
          const res = await groq.audio.transcriptions.create({
            file: audioFile,
            model: 'whisper-large-v3-turbo',
            temperature: 0,
          });
          transcript = String(res?.text || '').trim();
          if (transcript) {
            transcriptionStatus = 'Transcribed via Groq Whisper';
          }
        }
      } catch (whisperErr: any) {
        console.warn('Groq Whisper fallback failed:', whisperErr.message);
        transcriptionStatus = 'Could not automatically transcribe audio; attached as reference';
      }
    }

    const displayText = transcript
      ? `[Audio Transcription for ${filename}]:\n\n"${transcript}"`
      : `[Attached Audio File: ${filename} (${(size / 1024).toFixed(1)} KB, format: ${ext.toUpperCase()})]\nStatus: ${transcriptionStatus}`;

    return {
      name: filename,
      type: audioMime,
      category: 'audio',
      text: displayText,
      size,
      metadata: {
        extension: ext,
        transcriptionStatus,
        hasTranscript: !!transcript,
      },
    };
  }

  // 3. VIDEO (MP4, MOV, WEBM, MKV, AVI)
  if (
    mimetype.startsWith('video/') ||
    ['mp4', 'mov', 'webm', 'mkv', 'avi'].includes(ext)
  ) {
    const videoMime = mimetype && mimetype.startsWith('video/') ? mimetype : `video/${ext}`;
    return {
      name: filename,
      type: videoMime,
      category: 'video',
      text: `[Attached Video File: ${filename} (${(size / (1024 * 1024)).toFixed(2)} MB, container: ${ext.toUpperCase()})]\nNOVA is ready to discuss this video file, answer questions regarding its content, and guide you with video production, scripting, or analysis.`,
      size,
      metadata: { extension: ext, sizeInMB: (size / (1024 * 1024)).toFixed(2) },
    };
  }

  // 4. SPREADSHEETS (XLS, XLSX, CSV, ODS)
  if (
    ['xlsx', 'xls', 'csv', 'ods'].includes(ext) ||
    mimetype.includes('spreadsheet') ||
    mimetype.includes('excel') ||
    mimetype === 'text/csv'
  ) {
    try {
      const workbook = XLSX.read(buffer, { type: 'buffer' });
      const sheetSummaries: string[] = [];

      for (const sheetName of workbook.SheetNames) {
        const sheet = workbook.Sheets[sheetName];
        if (!sheet) continue;

        // Convert sheet to json array of objects or arrays
        const rows: any[][] = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' });
        if (rows.length === 0) {
          sheetSummaries.push(`### Sheet: ${sheetName} (Empty)`);
          continue;
        }

        const totalRows = rows.length;
        const totalCols = rows[0]?.length || 0;
        const previewRows = rows.slice(0, MAX_PREVIEW_TABLE_ROWS);

        // Build Markdown table representation
        let mdTable = '';
        if (previewRows.length > 0) {
          const headerRow = previewRows[0];
          mdTable += `| ${headerRow.map((h: any) => String(h || '').replace(/\|/g, '\\|')).join(' | ')} |\n`;
          mdTable += `| ${headerRow.map(() => '---').join(' | ')} |\n`;

          for (let r = 1; r < previewRows.length; r++) {
            const row = previewRows[r];
            const padded = headerRow.map((_: any, idx: number) => String(row[idx] ?? '').replace(/\|/g, '\\|'));
            mdTable += `| ${padded.join(' | ')} |\n`;
          }
        }

        // Compute real Data Analysis statistics across ALL rows for numeric columns
        const dataRows = rows.slice(1);
        const headers = (rows[0] || []).map((h: any, idx: number) => String(h || `Col ${idx + 1}`).trim());
        const statLines: string[] = [];

        if (dataRows.length >= 2 && headers.length > 0) {
          for (let c = 0; c < Math.min(headers.length, 24); c++) {
            const nums: number[] = [];
            let missing = 0;
            for (const row of dataRows) {
              const raw = row[c];
              if (raw === '' || raw === null || raw === undefined) {
                missing++;
                continue;
              }
              const cleanedNum = typeof raw === 'number'
                ? raw
                : Number(String(raw).replace(/[₹$,%\s,]/g, ''));
              if (Number.isFinite(cleanedNum) && String(raw).trim() !== '') {
                nums.push(cleanedNum);
              }
            }
            if (nums.length >= Math.max(2, Math.floor(dataRows.length * 0.4))) {
              const sorted = [...nums].sort((a, b) => a - b);
              const sum = nums.reduce((acc, v) => acc + v, 0);
              const mean = sum / nums.length;
              const mid = Math.floor(sorted.length / 2);
              const median =
                sorted.length % 2 === 0
                  ? (sorted[mid - 1] + sorted[mid]) / 2
                  : sorted[mid];
              const min = sorted[0];
              const max = sorted[sorted.length - 1];
              const fmt = (n: number) =>
                Number.isInteger(n) ? n.toLocaleString('en-IN') : Number(n.toFixed(2)).toLocaleString('en-IN');
              statLines.push(
                `| ${headers[c].replace(/\|/g, '\\|')} | ${nums.length} | ${fmt(sum)} | ${fmt(mean)} | ${fmt(median)} | ${fmt(min)} | ${fmt(max)} | ${missing} |`
              );
            }
          }
        }

        const statsBlock =
          statLines.length > 0
            ? `\n\n#### Computed Column Statistics (All ${dataRows.length} data rows)\n| Column | Count | Sum | Mean | Median | Min | Max | Missing |\n| --- | --- | --- | --- | --- | --- | --- | --- |\n${statLines.join('\n')}`
            : '';

        const note = totalRows > MAX_PREVIEW_TABLE_ROWS ? `\n*(Showing first ${MAX_PREVIEW_TABLE_ROWS} of ${totalRows} total rows; statistics computed across all rows)*` : '';
        sheetSummaries.push(`### Sheet: "${sheetName}" (${totalRows} rows, ${totalCols} columns)\n\n${mdTable}${note}${statsBlock}`);
      }

      const combinedText = `[Spreadsheet Analysis for ${filename}]\n\n${sheetSummaries.join('\n\n---\n\n')}`;
      return {
        name: filename,
        type: mimetype || 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        category: 'spreadsheet',
        text: combinedText,
        size,
        metadata: { sheetCount: workbook.SheetNames.length, sheets: workbook.SheetNames },
      };
    } catch (err: any) {
      throw new Error(`Failed to parse spreadsheet (${filename}): ${err.message}`);
    }
  }

  // 5. PRESENTATIONS (PPTX, ODP, PPT)
  if (['pptx', 'odp'].includes(ext)) {
    try {
      const zip = await JSZip.loadAsync(buffer);
      const slideTexts: string[] = [];

      if (ext === 'pptx') {
        // Find slide xml files: ppt/slides/slide1.xml, slide2.xml, etc.
        const slideFiles = Object.keys(zip.files)
          .filter((f) => /^ppt\/slides\/slide\d+\.xml$/i.test(f))
          .sort((a, b) => {
            const numA = parseInt(a.replace(/\D/g, ''), 10) || 0;
            const numB = parseInt(b.replace(/\D/g, ''), 10) || 0;
            return numA - numB;
          });

        for (let i = 0; i < slideFiles.length; i++) {
          const xml = await zip.files[slideFiles[i]].async('text');
          // Match all <a:t>...</a:t> text nodes in PPTX
          const matches = xml.match(/<a:t[^>]*>([\s\S]*?)<\/a:t>/g) || [];
          const text = matches
            .map((m) => m.replace(/<[^>]+>/g, '').trim())
            .filter(Boolean)
            .join(' ');
          slideTexts.push(`### Slide ${i + 1}\n${text || '[Slide with shapes or media only]'}`);
        }
      } else if (ext === 'odp') {
        // OpenDocument Presentation content.xml
        const contentXmlFile = zip.file('content.xml');
        if (contentXmlFile) {
          const xml = await contentXmlFile.async('text');
          const paragraphs = (xml.match(/<text:p[^>]*>([\s\S]*?)<\/text:p>/g) || [])
            .map((p) => p.replace(/<[^>]+>/g, '').trim())
            .filter(Boolean);
          slideTexts.push(paragraphs.join('\n\n'));
        }
      }

      const presentationContent = slideTexts.length > 0
        ? slideTexts.join('\n\n')
        : `[Presentation file parsed: ${filename} - No extractable text found in slides]`;

      return {
        name: filename,
        type: mimetype || 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
        category: 'presentation',
        text: `[Presentation Deck: ${filename}]\n\n${presentationContent}`,
        size,
        metadata: { slideCount: slideTexts.length },
      };
    } catch (err: any) {
      throw new Error(`Failed to parse presentation (${filename}): ${err.message}`);
    }
  }

  // 6. ARCHIVES (ZIP, TAR, GZ)
  if (['zip'].includes(ext)) {
    try {
      const zip = await JSZip.loadAsync(buffer);
      const fileList = Object.keys(zip.files);
      let totalUncompressed = 0;
      const entries: string[] = [];
      const extractedSnippets: string[] = [];

      for (let i = 0; i < Math.min(fileList.length, MAX_ZIP_FILES); i++) {
        const relativePath = fileList[i];
        // Protect against directory traversal attacks
        if (relativePath.includes('..') || relativePath.startsWith('/') || relativePath.startsWith('\\')) {
          continue;
        }

        const entry = zip.files[relativePath];
        entries.push(entry.dir ? `${relativePath} (directory)` : `${relativePath} (${(entry.comment?.length || 0)} bytes)`);

        // If file is a readable text / code file and total uncompressed size limit not exceeded
        if (!entry.dir && /\.(txt|md|json|js|ts|py|html|css|xml|csv|yaml|yml|sql)$/i.test(relativePath)) {
          if (totalUncompressed < MAX_ZIP_UNCOMPRESSED_BYTES) {
            const content = await entry.async('text');
            totalUncompressed += content.length;
            const snippet = content.slice(0, 3000);
            extractedSnippets.push(`--- File: ${relativePath} ---\n${snippet}${content.length > 3000 ? '\n...[truncated]' : ''}`);
          }
        }
      }

      const archiveReport = `[Archive Inspector: ${filename}]\n\n` +
        `Total Files in Archive: ${fileList.length}\n` +
        `File Tree:\n${entries.slice(0, 40).map((e) => `- ${e}`).join('\n')}` +
        (fileList.length > 40 ? `\n...and ${fileList.length - 40} more files` : '') +
        (extractedSnippets.length > 0 ? `\n\nExtracted Content Preview:\n\n${extractedSnippets.join('\n\n')}` : '');

      return {
        name: filename,
        type: 'application/zip',
        category: 'archive',
        text: archiveReport,
        size,
        metadata: { totalFiles: fileList.length },
      };
    } catch (err: any) {
      throw new Error(`Failed to inspect ZIP archive: ${err.message}`);
    }
  }

  // 7. PDF DOCUMENTS (Magic-byte + Ghostscript txtwrite + Gemini multimodal OCR/formula extraction with strict timeout)
  const isPdfMagic = hasPdfMagicHeader(buffer);
  if (mimetype === 'application/pdf' || ext === 'pdf' || isPdfMagic) {
    try {
      const safePdfName = filename.toLowerCase().endsWith('.pdf') ? filename : `${filename}.pdf`;
      const localParsed = extractPdfTextLightweight(buffer);
      let text = localParsed.text || '';

      // Fast local Ghostscript extraction handles compressed streams, Unicode/Devanagari fonts, and tables reliably
      const gsText = await extractPdfTextWithGhostscript(buffer);
      if (gsText && gsText.length > text.length) {
        text = gsText;
      }

      // Use Gemini 4 Hydrogen native multimodal PDF reading (<= 15MB, strict 14s timeout) for scanned PDFs,
      // handwritten pages, or math/science formulas so uploads NEVER hang and scanned documents are read accurately.
      const needsMultimodalPass =
        size <= 15 * 1024 * 1024 &&
        (text.length < 240 ||
          size <= 4 * 1024 * 1024 ||
          /[∫∑√±≤≥≠∞αβγθπΔ]|[=^].*[+\-*/]/.test(text));

      if (needsMultimodalPass) {
        try {
          const gemini = getGeminiClient();
          if (gemini) {
            const response = await Promise.race([
              gemini.models.generateContent({
                model: 'gemini-4-hydrogen',
                contents: {
                  parts: [
                    {
                      inlineData: {
                        mimeType: 'application/pdf',
                        data: buffer.toString('base64'),
                      },
                    },
                    {
                      text:
                        'Extract ALL readable text, headings, numbered points, tables, dates, numbers, and EVERY mathematical, physics, or chemistry formula from this PDF verbatim. ' +
                        'Transcribe equations using clean standard LaTeX ($...$ inline, $$...$$ block). Preserve exact structure without adding commentary.',
                    },
                  ],
                },
              }),
              new Promise<never>((_, reject) =>
                setTimeout(() => reject(new Error('Gemini PDF extraction timeout')), 14_000)
              ),
            ]);
            const aiText = response.text?.trim();
            if (aiText && aiText.length >= Math.min(20, text.length)) {
              text = aiText.slice(0, 80_000);
            }
          }
        } catch (geminiErr: any) {
          console.warn('Gemini PDF extraction fallback skipped:', geminiErr?.message || geminiErr);
        }
      }

      return {
        name: safePdfName,
        type: 'application/pdf',
        category: 'document',
        text:
          text ||
          `[PDF uploaded: ${safePdfName}, ${localParsed.numPages} page(s), ${(size / 1024).toFixed(1)} KB. Ready for compression/resize or visual inspection.]`,
        size,
        metadata: { numPages: localParsed.numPages, hasText: Boolean(text.trim()) },
      };
    } catch (err: any) {
      throw new Error(`Failed to parse PDF document (${filename}): ${err.message}`);
    }
  }

  // 8. WORD (.docx) & OPENDOCUMENT (.odt)
  if (
    mimetype === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
    ext === 'docx'
  ) {
    try {
      const result = await mammoth.extractRawText({ buffer });
      return {
        name: filename,
        type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        category: 'document',
        text: result.value.trim() || '[Empty Word document]',
        size,
      };
    } catch (err: any) {
      throw new Error(`Failed to parse DOCX document: ${err.message}`);
    }
  }

  if (ext === 'odt') {
    try {
      const zip = await JSZip.loadAsync(buffer);
      const contentXml = zip.file('content.xml');
      if (contentXml) {
        const xml = await contentXml.async('text');
        const text = (xml.match(/<text:[ph][^>]*>([\s\S]*?)<\/text:[ph]>/g) || [])
          .map((t) => t.replace(/<[^>]+>/g, '').trim())
          .filter(Boolean)
          .join('\n\n');
        return {
          name: filename,
          type: 'application/vnd.oasis.opendocument.text',
          category: 'document',
          text: text || '[Empty ODT document]',
          size,
        };
      }
    } catch (err: any) {
      throw new Error(`Failed to parse ODT document: ${err.message}`);
    }
  }

  // 9. RICH TEXT FORMAT (.rtf)
  if (ext === 'rtf' || mimetype === 'application/rtf') {
    try {
      const rawRtf = buffer.toString('utf-8');
      // Simple regex stripper for RTF tags
      const cleaned = rawRtf
        .replace(/\\par[d]?/g, '\n')
        .replace(/\\[a-zA-Z0-9\-]+ ?/g, '')
        .replace(/[{}]/g, '')
        .trim();
      return {
        name: filename,
        type: 'application/rtf',
        category: 'document',
        text: cleaned || '[Empty RTF document]',
        size,
      };
    } catch (err: any) {
      throw new Error(`Failed to parse RTF: ${err.message}`);
    }
  }

  // 10. YAML & JSON DATA FORMATS
  if (['yaml', 'yml'].includes(ext)) {
    try {
      const rawText = buffer.toString('utf-8');
      const parsedObj = yaml.parse(rawText);
      const formattedJson = JSON.stringify(parsedObj, null, 2);
      return {
        name: filename,
        type: 'application/x-yaml',
        category: 'data',
        text: `[YAML Data File: ${filename}]\n\`\`\`yaml\n${rawText}\n\`\`\`\n\nParsed Data Structure (JSON equivalent):\n\`\`\`json\n${formattedJson}\n\`\`\``,
        size,
      };
    } catch (err: any) {
      // Return as raw text if YAML parsing errors
      return {
        name: filename,
        type: 'application/x-yaml',
        category: 'data',
        text: buffer.toString('utf-8'),
        size,
      };
    }
  }

  if (ext === 'json' || mimetype === 'application/json') {
    try {
      const rawText = buffer.toString('utf-8');
      const parsedObj = JSON.parse(rawText);
      const prettyJson = JSON.stringify(parsedObj, null, 2);
      return {
        name: filename,
        type: 'application/json',
        category: 'data',
        text: `[JSON Data File: ${filename}]\n\`\`\`json\n${prettyJson}\n\`\`\``,
        size,
      };
    } catch {
      return {
        name: filename,
        type: 'application/json',
        category: 'data',
        text: buffer.toString('utf-8'),
        size,
      };
    }
  }

  // 11. HTML / XML
  if (['html', 'htm', 'xml'].includes(ext) || mimetype.includes('html') || mimetype.includes('xml')) {
    const rawText = buffer.toString('utf-8');
    return {
      name: filename,
      type: mimetype || `text/${ext}`,
      category: 'data',
      text: `[Source: ${filename}]\n\`\`\`${ext}\n${rawText}\n\`\`\``,
      size,
    };
  }

  // 12. CODE FILES (JS, TS, JSX, TSX, PY, JAVA, C, CPP, CSS, SQL, PHP, SH, GO, RS, RB)
  const codeExtensions = ['js', 'ts', 'jsx', 'tsx', 'py', 'java', 'c', 'cpp', 'h', 'hpp', 'css', 'sql', 'php', 'sh', 'go', 'rs', 'rb'];
  if (codeExtensions.includes(ext)) {
    const rawCode = buffer.toString('utf-8');
    const lines = rawCode.split('\n').length;
    return {
      name: filename,
      type: mimetype || 'text/plain',
      category: 'code',
      text: `[Source Code File: ${filename} (${lines} lines)]\n\`\`\`${ext}\n${rawCode}\n\`\`\``,
      size,
      metadata: { lines, extension: ext },
    };
  }

  // 13. FALLBACK: Plain Text & Markdown
  try {
    const text = buffer.toString('utf-8');
    return {
      name: filename,
      type: mimetype || 'text/plain',
      category: ext === 'md' ? 'document' : 'other',
      text,
      size,
    };
  } catch (err: any) {
    throw new Error(`Failed to decode file contents as text: ${err.message}`);
  }
}
