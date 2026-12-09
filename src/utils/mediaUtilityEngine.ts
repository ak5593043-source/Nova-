import { UtilityFileOutput } from '../types/chat.ts';
import { apiUrl } from './apiBase.ts';

export type MediaUtilityIntent =
  | {
      kind: 'photo-resize';
      widthPx?: number;
      heightPx?: number;
      targetKb?: number;
      minKb?: number;
      format: 'image/jpeg' | 'image/png' | 'image/webp';
      presetLabel?: string;
      cropMode: 'cover' | 'contain';
    }
  | {
      kind: 'image-to-format';
      targetFormat: 'png' | 'jpeg' | 'webp' | 'bmp' | 'ico' | 'svg' | 'html';
      widthPx?: number;
      heightPx?: number;
      targetKb?: number;
      minKb?: number;
      cropMode: 'cover' | 'contain';
    }
  | {
      kind: 'pdf-compress';
      targetKb: number;
      minKb?: number;
    }
  | {
      kind: 'images-to-pdf';
      targetKb?: number;
      minKb?: number;
    }
  | {
      kind: 'pdf-to-images';
      format: 'png' | 'jpeg' | 'webp';
    }
  | {
      kind: 'pdf-to-format';
      targetFormat: 'html' | 'txt' | 'md' | 'json';
    }
  | {
      kind: 'file-to-format';
      targetFormat: 'pdf' | 'html' | 'txt' | 'md' | 'json' | 'csv';
      targetKb?: number;
      minKb?: number;
    };

export function formatBytesExact(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  return `${(kb / 1024).toFixed(2)} MB`;
}

/**
 * Parses a target file size (or range like "20 to 50 KB", "20-50kb", "100 se 200 kb ke beech", "under 150 kb", "1.5 mb")
 * into exact KB values.
 */
export function parseTargetSizeKb(text: string): { targetKb?: number; minKb?: number } {
  const normalized = (text || '').replace(/,/g, '');

  // Range pattern: "20 se 50 kb", "20-50 kb", "20 to 50 kb", "between 100 and 200 kb"
  const rangeRe =
    /\b(\d+(?:\.\d+)?)\s*(?:kb|k\.b\.)?\s*(?:-|to|se|and|–|—)\s*(\d+(?:\.\d+)?)\s*(kb|k\.b\.|mb|m\.b\.)\b/i;
  const rangeMatch = rangeRe.exec(normalized);
  if (rangeMatch) {
    const unit = rangeMatch[3].toLowerCase().startsWith('m') ? 1024 : 1;
    const a = parseFloat(rangeMatch[1]) * unit;
    const b = parseFloat(rangeMatch[2]) * unit;
    if (Number.isFinite(a) && Number.isFinite(b) && b > 0) {
      const minKb = Math.min(a, b);
      const maxKb = Math.max(a, b);
      return { minKb, targetKb: maxKb };
    }
  }

  // Single size pattern: "50 kb", "150kb", "0.5 mb", "200 KB ke andar", "under 100kb"
  const singleRe = /\b(\d+(?:\.\d+)?)\s*(kb|k\.b\.|mb|m\.b\.)\b/i;
  const singleMatch = singleRe.exec(normalized);
  if (singleMatch) {
    const val = parseFloat(singleMatch[1]);
    const unit = singleMatch[2].toLowerCase().startsWith('m') ? 1024 : 1;
    if (Number.isFinite(val) && val > 0) {
      return { targetKb: val * unit };
    }
  }

  return {};
}

/**
 * Extracts requested photo dimensions in pixels, converting cm/mm/inches at 300 DPI
 * and recognizing common Indian exam & ID presets (Passport, Signature, PAN, SSC, UPSC, NEET).
 */
export function parsePhotoDimensions(text: string): {
  widthPx?: number;
  heightPx?: number;
  presetLabel?: string;
  defaultTargetKb?: number;
  defaultMinKb?: number;
} {
  const lower = (text || '').toLowerCase();

  // Explicit pixel pair: "300x400", "300 x 400 px", "300*400", "300 by 400"
  const pxMatch = /\b(\d{2,4})\s*(?:px)?\s*(?:x|×|\*|by)\s*(\d{2,4})\s*(?:px|pixel|pixels)?\b/i.exec(text);
  if (pxMatch) {
    const w = parseInt(pxMatch[1], 10);
    const h = parseInt(pxMatch[2], 10);
    if (w >= 16 && w <= 6000 && h >= 16 && h <= 6000) {
      // Check if unit right after is cm or mm or inch
      const tail = text.slice(pxMatch.index + pxMatch[0].length, pxMatch.index + pxMatch[0].length + 12);
      if (/^\s*cm\b/i.test(tail)) {
        return { widthPx: Math.round((w / 2.54) * 300), heightPx: Math.round((h / 2.54) * 300), presetLabel: `${w}×${h} cm (300 DPI)` };
      }
      if (/^\s*mm\b/i.test(tail)) {
        return { widthPx: Math.round((w / 25.4) * 300), heightPx: Math.round((h / 25.4) * 300), presetLabel: `${w}×${h} mm (300 DPI)` };
      }
      return { widthPx: w, heightPx: h };
    }
  }

  // Physical cm/mm pair with decimals: "3.5 x 4.5 cm", "35x45 mm", "2x2 inch"
  const cmMatch = /\b(\d+(?:\.\d+)?)\s*(?:cm)?\s*(?:x|×|\*|by)\s*(\d+(?:\.\d+)?)\s*(cm|mm|in|inch|inches)\b/i.exec(text);
  if (cmMatch) {
    const wVal = parseFloat(cmMatch[1]);
    const hVal = parseFloat(cmMatch[2]);
    const unit = cmMatch[3].toLowerCase();
    const factor = unit === 'cm' ? 300 / 2.54 : unit === 'mm' ? 300 / 25.4 : 300;
    const widthPx = Math.max(20, Math.min(4500, Math.round(wVal * factor)));
    const heightPx = Math.max(20, Math.min(4500, Math.round(hVal * factor)));
    return { widthPx, heightPx, presetLabel: `${wVal}×${hVal} ${unit} (300 DPI)` };
  }

  // Single width or height: "width 500 px", "500px wide"
  const singleW = /\b(?:width|w)\s*[:=]?\s*(\d{2,4})\s*(?:px)?\b/i.exec(text);
  const singleH = /\b(?:height|h)\s*[:=]?\s*(\d{2,4})\s*(?:px)?\b/i.exec(text);
  if (singleW || singleH) {
    return {
      widthPx: singleW ? Math.max(16, Math.min(6000, parseInt(singleW[1], 10))) : undefined,
      heightPx: singleH ? Math.max(16, Math.min(6000, parseInt(singleH[1], 10))) : undefined,
    };
  }

  // Common Indian government/exam/ID photo presets
  if (/\b(signature|sign\s*resize|sign\s*photo|hastakshar)\b/i.test(lower)) {
    return {
      widthPx: 280,
      heightPx: 120,
      presetLabel: 'Signature (3.5×1.5 cm)',
      defaultMinKb: 10,
      defaultTargetKb: 20,
    };
  }
  if (/\b(pan\s*card|nsdl|utiitsl)\b/i.test(lower)) {
    return {
      widthPx: 213,
      heightPx: 213,
      presetLabel: 'PAN Card Photo (213×213 px)',
      defaultTargetKb: 50,
    };
  }
  if (/\b(upsc)\b/i.test(lower)) {
    return {
      widthPx: 550,
      heightPx: 550,
      presetLabel: 'UPSC Photo (550×550 px)',
      defaultMinKb: 20,
      defaultTargetKb: 300,
    };
  }
  if (/\b(passport|ssc|neet|jee|ibps|railway|rrb|form\s*photo|visa\s*photo|id\s*photo)\b/i.test(lower)) {
    return {
      widthPx: 413,
      heightPx: 531,
      presetLabel: 'Passport Size (3.5×4.5 cm)',
      defaultMinKb: 20,
      defaultTargetKb: 50,
    };
  }

  return {};
}

/**
 * Detects whether a user message is asking Xenosh to perform a real deterministic
 * format conversion or resize/compress task (Image ↔ PDF, PDF → Image/HTML/TXT/MD/JSON,
 * Image → PNG/JPG/WEBP/BMP/ICO/SVG/HTML, or Document ↔ PDF/HTML/TXT/MD/JSON/CSV).
 */
export function detectMediaUtilityRequest(
  prompt: string,
  context: { hasPdf: boolean; hasImage: boolean; hasDocument?: boolean }
): MediaUtilityIntent | null {
  const text = (prompt || '').trim();
  if (!text) return null;

  const { targetKb, minKb } = parseTargetSizeKb(text);
  const dims = parsePhotoDimensions(text);

  const mentionsPdf = /\bpdf\b|पीडीएफ|पीडीऍफ़/i.test(text);
  const mentionsHtml = /\b(html|htm|webpage|web\s*page)\b|एचटीएमएल/i.test(text);
  const mentionsTxt = /\b(txt|plain\s*text|text\s*file)\b/i.test(text);
  const mentionsMd = /\b(markdown|md\s*file|\.md)\b/i.test(text);
  const mentionsJson = /\bjson\b/i.test(text);
  const mentionsCsv = /\bcsv\b/i.test(text);
  const mentionsSvg = /\bsvg\b/i.test(text);
  const mentionsBmp = /\bbmp\b/i.test(text);
  const mentionsIco = /\b(ico|favicon|icon\s*file)\b/i.test(text);
  const mentionsPng = /\bpng\b/i.test(text);
  const mentionsJpg = /\b(jpg|jpeg)\b/i.test(text);
  const mentionsWebp = /\bwebp\b/i.test(text);
  const mentionsImageWord =
    /\b(photo|photos|image|images|pic|pics|picture|pictures|img|jpg|jpeg|png|webp|bmp|svg|ico|signature|sign|passport|selfie|tasveer|फोटो|इमेज|तस्वीर)\b/i.test(
      text
    );

  const mentionsConvertAction =
    /\b(convert|change|badal|badlo|banao|bana\s*do|bana\s*de|make|export|save\s*as|turn|transform|format|to\s+(?:pdf|png|jpg|jpeg|webp|html|htm|txt|md|markdown|json|csv|svg|bmp|ico|image|images|photo|photos)|me\s+(?:convert|change|badal|badlo|bana|banao)|mein\s+(?:convert|change|badal|badlo|bana|banao))\b|कन्वर्ट|बदल|बना\s*दो|फ़ॉर्मेट/i.test(
      text
    );

  const mentionsResizeOrCompress =
    /\b(resize|resizing|compress|reduce|shrink|smaller|chhota|chota|kam\s*kar|kam\s*karo|size\s*(?:kam|change|set|kar|karo|banao)|crop|convert|format|kb\s*(?:ka|ke|ki|me|mein|tak|under|andar)?|mb\s*(?:ka|ke|ki|me|mein|tak|under|andar)?|passport\s*size)\b|साइज\s*कम|कंप्रेस|रीसाइज/i.test(
      text
    );

  // Explicit "X to Y" target helpers so "pdf to image" vs "image to pdf" is 100% unambiguous!
  const explicitPdfToImage =
    /\bpdf\s*(?:to|se|ko|into|->|=>)\s*(?:an?\s*)?(?:image|images|img|photo|photos|pic|pics|picture|png|jpg|jpeg|webp)\b/i.test(
      text
    );
  const explicitImageToPdf =
    /\b(?:image|images|img|photo|photos|pic|pics|picture|jpg|jpeg|png|webp)\s*(?:to|se|ko|into|->|=>)\s*(?:a\s*)?pdf\b/i.test(
      text
    );
  const explicitPdfToHtml =
    /\bpdf\s*(?:to|se|ko|into|->|=>)\s*(?:an?\s*)?(?:html|htm|webpage|web\s*page)\b/i.test(text);
  const explicitPdfToText =
    /\bpdf\s*(?:to|se|ko|into|->|=>)\s*(?:a\s*)?(?:txt|text|markdown|md|json)\b/i.test(text);

  // 1. PDF → Image (PNG / JPG / WEBP)
  if (
    context.hasPdf &&
    !explicitImageToPdf &&
    (explicitPdfToImage ||
      ((mentionsPng || mentionsJpg || mentionsWebp || /\b(image|images|photo|photos|pic|pics|picture|tasveer|फोटो|इमेज)\b/i.test(text)) &&
        mentionsConvertAction &&
        !context.hasImage))
  ) {
    const format: 'png' | 'jpeg' | 'webp' = mentionsJpg
      ? 'jpeg'
      : mentionsWebp
      ? 'webp'
      : 'png';
    return { kind: 'pdf-to-images', format };
  }

  // 2. PDF → HTML / TXT / Markdown / JSON
  if (
    context.hasPdf &&
    (explicitPdfToHtml ||
      explicitPdfToText ||
      (mentionsConvertAction && (mentionsHtml || mentionsTxt || mentionsMd || mentionsJson)))
  ) {
    const targetFormat: 'html' | 'txt' | 'md' | 'json' = mentionsHtml
      ? 'html'
      : mentionsJson
      ? 'json'
      : mentionsMd
      ? 'md'
      : 'txt';
    return { kind: 'pdf-to-format', targetFormat };
  }

  // 3. Photo(s) → PDF conversion (with optional target KB)
  const wantsImageToPdf =
    context.hasImage &&
    mentionsPdf &&
    (explicitImageToPdf ||
      ((mentionsConvertAction || /\b(is\s*ka|iska|in\s*ka|inka|bana|banao|create|make)\b/i.test(text)) &&
        (!context.hasPdf || mentionsImageWord)));

  if (wantsImageToPdf) {
    return {
      kind: 'images-to-pdf',
      targetKb,
      minKb,
    };
  }

  // 4. Image → Special Formats (HTML / SVG / BMP / ICO) or Explicit Format Change (PNG / JPG / WEBP)
  if (context.hasImage && !mentionsPdf) {
    const cropMode: 'cover' | 'contain' =
      /\b(no\s*crop|without\s*crop|fit|pad|border|stretch)\b/i.test(text) ? 'contain' : 'cover';

    if ((mentionsHtml || mentionsSvg || mentionsBmp || mentionsIco) && mentionsConvertAction) {
      const targetFormat: 'html' | 'svg' | 'bmp' | 'ico' = mentionsHtml
        ? 'html'
        : mentionsSvg
        ? 'svg'
        : mentionsIco
        ? 'ico'
        : 'bmp';
      return {
        kind: 'image-to-format',
        targetFormat,
        widthPx: dims.widthPx,
        heightPx: dims.heightPx,
        targetKb,
        minKb,
        cropMode,
      };
    }
  }

  // 5. Uploaded PDF compression / target-KB resizing
  if (
    context.hasPdf &&
    (mentionsPdf || !context.hasImage) &&
    targetKb &&
    (mentionsResizeOrCompress || /\b(kb|mb)\b/i.test(text))
  ) {
    return {
      kind: 'pdf-compress',
      targetKb,
      minKb,
    };
  }

  // 6. Photo resizing / target-KB compression / PNG-JPG-WEBP format conversion
  if (
    context.hasImage &&
    !mentionsPdf &&
    (Boolean(dims.widthPx || dims.heightPx) ||
      Boolean(targetKb) ||
      mentionsResizeOrCompress ||
      (mentionsConvertAction && (mentionsPng || mentionsJpg || mentionsWebp)))
  ) {
    let format: 'image/jpeg' | 'image/png' | 'image/webp' = 'image/jpeg';
    if (mentionsPng) format = 'image/png';
    else if (mentionsWebp) format = 'image/webp';

    const cropMode: 'cover' | 'contain' =
      /\b(no\s*crop|without\s*crop|fit|pad|border|stretch)\b/i.test(text) ? 'contain' : 'cover';

    const effectiveTargetKb = targetKb ?? dims.defaultTargetKb;
    const effectiveMinKb = minKb ?? (targetKb ? undefined : dims.defaultMinKb);

    return {
      kind: 'photo-resize',
      widthPx: dims.widthPx,
      heightPx: dims.heightPx,
      targetKb: effectiveTargetKb,
      minKb: effectiveMinKb,
      format,
      presetLabel: dims.presetLabel,
      cropMode,
    };
  }

  // 7. General Document / Text / HTML / CSV / JSON / DOCX → PDF / HTML / TXT / MD / JSON / CSV
  if (
    context.hasDocument &&
    mentionsConvertAction &&
    (mentionsPdf || mentionsHtml || mentionsTxt || mentionsMd || mentionsJson || mentionsCsv)
  ) {
    const targetFormat: 'pdf' | 'html' | 'txt' | 'md' | 'json' | 'csv' = mentionsPdf
      ? 'pdf'
      : mentionsHtml
      ? 'html'
      : mentionsJson
      ? 'json'
      : mentionsCsv
      ? 'csv'
      : mentionsMd
      ? 'md'
      : 'txt';
    return {
      kind: 'file-to-format',
      targetFormat,
      targetKb,
      minKb,
    };
  }

  return null;
}

function loadHtmlImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not decode image for resizing.'));
    img.src = src;
  });
}

function canvasToBlob(canvas: HTMLCanvasElement, mimeType: string, quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Canvas failed to export resized image.'));
      },
      mimeType,
      quality
    );
  });
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to encode processed file.'));
    reader.readAsDataURL(blob);
  });
}

function renderResizedCanvas(
  img: HTMLImageElement,
  targetW: number,
  targetH: number,
  mimeType: string,
  cropMode: 'cover' | 'contain'
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(targetW));
  canvas.height = Math.max(1, Math.round(targetH));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D canvas context unavailable');

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  if (mimeType === 'image/jpeg') {
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }

  const srcW = img.naturalWidth || img.width;
  const srcH = img.naturalHeight || img.height;

  if (cropMode === 'cover') {
    const scale = Math.max(canvas.width / srcW, canvas.height / srcH);
    const drawW = srcW * scale;
    const drawH = srcH * scale;
    const dx = (canvas.width - drawW) / 2;
    // Slight upward bias (0.38) keeps faces centered nicely on passport photos!
    const dy = (canvas.height - drawH) * 0.38;
    ctx.drawImage(img, dx, dy, drawW, drawH);
  } else {
    const scale = Math.min(canvas.width / srcW, canvas.height / srcH);
    const drawW = srcW * scale;
    const drawH = srcH * scale;
    const dx = (canvas.width - drawW) / 2;
    const dy = (canvas.height - drawH) / 2;
    ctx.drawImage(img, dx, dy, drawW, drawH);
  }

  return canvas;
}

/**
 * Resizes and/or compresses an image with exact pixel dimensions and binary-search
 * byte-level target-KB accuracy right inside the browser.
 */
export async function resizePhotoAccuratelyInBrowser(
  sourceDataUrl: string,
  originalName: string,
  originalSizeBytes: number,
  spec: Extract<MediaUtilityIntent, { kind: 'photo-resize' }>
): Promise<UtilityFileOutput> {
  const img = await loadHtmlImage(sourceDataUrl);
  const srcW = img.naturalWidth || img.width;
  const srcH = img.naturalHeight || img.height;

  const dimensionsLocked = Boolean(spec.widthPx || spec.heightPx);
  let outW = spec.widthPx || srcW;
  let outH = spec.heightPx || srcH;
  if (spec.widthPx && !spec.heightPx) {
    outH = Math.max(1, Math.round((spec.widthPx / srcW) * srcH));
  } else if (!spec.widthPx && spec.heightPx) {
    outW = Math.max(1, Math.round((spec.heightPx / srcH) * srcW));
  }

  const mimeType = spec.format;
  const ext = mimeType === 'image/png' ? 'png' : mimeType === 'image/webp' ? 'webp' : 'jpg';
  const baseName = originalName.replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 40) || 'photo';

  const targetBytes = spec.targetKb ? Math.floor(spec.targetKb * 1024) : undefined;
  const minBytes = spec.minKb ? Math.ceil(spec.minKb * 1024) : 0;

  let bestBlob: Blob | null = null;
  let finalW = outW;
  let finalH = outH;

  if (!targetBytes) {
    const canvas = renderResizedCanvas(img, outW, outH, mimeType, spec.cropMode);
    bestBlob = await canvasToBlob(canvas, mimeType, mimeType === 'image/png' ? undefined : 0.92);
  } else {
    // Try at requested dimensions first; if dimensions weren't locked and even min quality exceeds targetBytes, scale down smoothly
    const scaleFactors = dimensionsLocked
      ? [1]
      : [1, 0.85, 0.72, 0.6, 0.5, 0.4, 0.32, 0.24, 0.18];

    let smallestBlob: Blob | null = null;
    let smallestDims = { w: outW, h: outH };

    for (const factor of scaleFactors) {
      const curW = Math.max(24, Math.round(outW * factor));
      const curH = Math.max(24, Math.round(outH * factor));
      const canvas = renderResizedCanvas(img, curW, curH, mimeType, spec.cropMode);

      if (mimeType === 'image/png') {
        const pngBlob = await canvasToBlob(canvas, 'image/png');
        if (!smallestBlob || pngBlob.size < smallestBlob.size) {
          smallestBlob = pngBlob;
          smallestDims = { w: curW, h: curH };
        }
        if (pngBlob.size <= targetBytes) {
          bestBlob = pngBlob;
          finalW = curW;
          finalH = curH;
          break;
        }
        continue;
      }

      // Check high quality first
      const hiBlob = await canvasToBlob(canvas, mimeType, 0.95);
      if (!smallestBlob || hiBlob.size < smallestBlob.size) {
        smallestBlob = hiBlob;
        smallestDims = { w: curW, h: curH };
      }
      if (hiBlob.size <= targetBytes) {
        bestBlob = hiBlob;
        finalW = curW;
        finalH = curH;
        break;
      }

      // Check low quality floor
      const loBlob = await canvasToBlob(canvas, mimeType, 0.08);
      if (loBlob.size < smallestBlob.size) {
        smallestBlob = loBlob;
        smallestDims = { w: curW, h: curH };
      }
      if (loBlob.size > targetBytes) {
        continue;
      }

      // Precision binary search (12 steps) to hit highest sharpness strictly <= targetBytes
      let lo = 0.08;
      let hi = 0.95;
      let candidate = loBlob;
      for (let step = 0; step < 12; step++) {
        const mid = (lo + hi) / 2;
        const b = await canvasToBlob(canvas, mimeType, mid);
        if (b.size <= targetBytes) {
          candidate = b;
          lo = mid;
        } else {
          hi = mid;
        }
      }

      bestBlob = candidate;
      finalW = curW;
      finalH = curH;
      break;
    }

    if (!bestBlob && smallestBlob) {
      bestBlob = smallestBlob;
      finalW = smallestDims.w;
      finalH = smallestDims.h;
    }
  }

  if (!bestBlob) {
    throw new Error('Could not generate resized image.');
  }

  const finalDataUrl = await blobToDataUrl(bestBlob);
  const targetMet = targetBytes
    ? bestBlob.size <= targetBytes && (!minBytes || bestBlob.size >= minBytes)
    : true;

  const sizeSuffix = spec.targetKb ? `_${Math.round(spec.targetKb)}kb` : `_${finalW}x${finalH}`;
  return {
    id: `util_photo_${Date.now()}`,
    kind: 'photo',
    filename: `${baseName}${sizeSuffix}.${ext}`,
    mimeType,
    dataUrl: finalDataUrl,
    originalSizeBytes,
    finalSizeBytes: bestBlob.size,
    targetSizeKb: spec.targetKb,
    minTargetSizeKb: spec.minKb,
    targetMet,
    width: finalW,
    height: finalH,
    summary: spec.presetLabel
      ? `${spec.presetLabel} · ${finalW}×${finalH} px`
      : `${finalW}×${finalH} px · ${ext.toUpperCase()}`,
  };
}

/**
 * Calls server Ghostscript PDF compressor to produce a real verified target-KB PDF.
 */
export async function compressPdfViaServer(
  pdfDataUrl: string,
  originalName: string,
  targetKb: number,
  minKb?: number
): Promise<UtilityFileOutput> {
  const res = await fetch(apiUrl('/api/utility/compress-pdf'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      filename: originalName,
      base64: pdfDataUrl,
      targetKb,
      minKb,
    }),
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'PDF compression failed');
  }

  const data = await res.json();
  return {
    id: `util_pdf_${Date.now()}`,
    kind: 'pdf',
    filename: data.filename,
    mimeType: 'application/pdf',
    dataUrl: `data:application/pdf;base64,${data.pdfBase64}`,
    originalSizeBytes: data.originalBytes,
    finalSizeBytes: data.finalBytes,
    targetSizeKb: data.targetKb,
    minTargetSizeKb: data.minKb,
    targetMet: Boolean(data.targetMet),
    pageCount: data.pageCount,
    summary: `${data.pageCount || 1} page${(data.pageCount || 1) === 1 ? '' : 's'} · Optimized PDF`,
  };
}

/**
 * Calls server Image-to-PDF engine to pack 1 or more photos into a target-KB PDF.
 */
export async function convertImagesToPdfViaServer(
  files: Array<{ name: string; mimeType: string; dataUrl: string }>,
  targetKb?: number,
  minKb?: number
): Promise<UtilityFileOutput> {
  const res = await fetch(apiUrl('/api/utility/images-to-pdf'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      images: files.map((f) => ({
        name: f.name,
        mimeType: f.mimeType,
        base64: f.dataUrl,
      })),
      targetKb,
      minKb,
    }),
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Image to PDF conversion failed');
  }

  const data = await res.json();
  return {
    id: `util_imgpdf_${Date.now()}`,
    kind: 'pdf',
    filename: data.filename,
    mimeType: 'application/pdf',
    dataUrl: `data:application/pdf;base64,${data.pdfBase64}`,
    originalSizeBytes: data.originalBytes,
    finalSizeBytes: data.finalBytes,
    targetSizeKb: data.targetKb,
    minTargetSizeKb: data.minKb,
    targetMet: Boolean(data.targetMet),
    pageCount: data.pageCount,
    summary: `${data.pageCount || files.length} photo page${(data.pageCount || files.length) === 1 ? '' : 's'} · PDF`,
  };
}

/**
 * Converts an uploaded image in-browser into HTML, SVG, BMP, or ICO cleanly.
 */
export async function convertImageToSpecialFormatInBrowser(
  sourceDataUrl: string,
  originalName: string,
  originalSizeBytes: number,
  spec: Extract<MediaUtilityIntent, { kind: 'image-to-format' }>
): Promise<UtilityFileOutput> {
  const img = await loadHtmlImage(sourceDataUrl);
  const srcW = img.naturalWidth || img.width;
  const srcH = img.naturalHeight || img.height;
  const baseName =
    originalName.replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 40) || 'image';

  const outW = spec.targetFormat === 'ico' ? spec.widthPx || 256 : spec.widthPx || srcW;
  const outH = spec.targetFormat === 'ico' ? spec.heightPx || 256 : spec.heightPx || srcH;

  if (spec.targetFormat === 'html') {
    const canvas = renderResizedCanvas(img, outW, outH, 'image/png', spec.cropMode);
    const pngDataUrl = canvas.toDataURL('image/png');
    const safeTitle = baseName.replace(/[<>&"]/g, '');
    const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${safeTitle}</title>
  <style>
    body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #0b1020; padding: 24px; box-sizing: border-box; }
    figure { margin: 0; max-width: 100%; text-align: center; font-family: system-ui, sans-serif; color: #e2e8f0; }
    img { max-width: 100%; height: auto; border-radius: 14px; box-shadow: 0 20px 50px rgba(0,0,0,0.45); display: block; margin: 0 auto; }
    figcaption { margin-top: 12px; font-size: 13px; opacity: 0.78; }
  </style>
</head>
<body>
  <figure>
    <img src="${pngDataUrl}" alt="${safeTitle}" width="${outW}" height="${outH}" />
    <figcaption>${safeTitle} · ${outW}×${outH} px</figcaption>
  </figure>
</body>
</html>`;
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const dataUrl = await blobToDataUrl(blob);
    return {
      id: `util_html_${Date.now()}`,
      kind: 'html',
      filename: `${baseName}.html`,
      mimeType: 'text/html',
      dataUrl,
      originalSizeBytes,
      finalSizeBytes: blob.size,
      width: outW,
      height: outH,
      summary: `${outW}×${outH} px · Standalone HTML`,
    };
  }

  if (spec.targetFormat === 'svg') {
    const canvas = renderResizedCanvas(img, outW, outH, 'image/png', spec.cropMode);
    const pngDataUrl = canvas.toDataURL('image/png');
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${outW}" height="${outH}" viewBox="0 0 ${outW} ${outH}">
  <image href="${pngDataUrl}" width="${outW}" height="${outH}" preserveAspectRatio="xMidYMid meet" />
</svg>`;
    const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
    const dataUrl = await blobToDataUrl(blob);
    return {
      id: `util_svg_${Date.now()}`,
      kind: 'photo',
      filename: `${baseName}.svg`,
      mimeType: 'image/svg+xml',
      dataUrl,
      originalSizeBytes,
      finalSizeBytes: blob.size,
      width: outW,
      height: outH,
      summary: `${outW}×${outH} px · SVG`,
    };
  }

  if (spec.targetFormat === 'ico') {
    const iconDim = Math.min(256, Math.max(16, Math.min(outW, outH)));
    const canvas = renderResizedCanvas(img, iconDim, iconDim, 'image/png', 'cover');
    const pngBlob = await canvasToBlob(canvas, 'image/png');
    const pngBytes = new Uint8Array(await pngBlob.arrayBuffer());
    // Valid ICO header + directory entry wrapping PNG payload
    const ico = new Uint8Array(22 + pngBytes.length);
    const view = new DataView(ico.buffer);
    view.setUint16(0, 0, true); // reserved
    view.setUint16(2, 1, true); // type 1 = ICO
    view.setUint16(4, 1, true); // 1 image
    ico[6] = iconDim >= 256 ? 0 : iconDim;
    ico[7] = iconDim >= 256 ? 0 : iconDim;
    ico[8] = 0; // color palette
    ico[9] = 0;
    view.setUint16(10, 1, true); // color planes
    view.setUint16(12, 32, true); // bits per pixel
    view.setUint32(14, pngBytes.length, true);
    view.setUint32(18, 22, true); // image data offset
    ico.set(pngBytes, 22);
    const blob = new Blob([ico], { type: 'image/x-icon' });
    const dataUrl = await blobToDataUrl(blob);
    return {
      id: `util_ico_${Date.now()}`,
      kind: 'photo',
      filename: `${baseName}.ico`,
      mimeType: 'image/x-icon',
      dataUrl,
      originalSizeBytes,
      finalSizeBytes: blob.size,
      width: iconDim,
      height: iconDim,
      summary: `${iconDim}×${iconDim} px · ICO Icon`,
    };
  }

  // Real uncompressed 24-bit BMP encoder
  const canvas = renderResizedCanvas(img, outW, outH, 'image/jpeg', spec.cropMode);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D canvas context unavailable');
  const imgData = ctx.getImageData(0, 0, outW, outH);
  const rowSize = Math.floor((24 * outW + 31) / 32) * 4;
  const pixelArraySize = rowSize * outH;
  const fileSize = 54 + pixelArraySize;
  const bmp = new Uint8Array(fileSize);
  const view = new DataView(bmp.buffer);
  bmp[0] = 0x42; // 'B'
  bmp[1] = 0x4d; // 'M'
  view.setUint32(2, fileSize, true);
  view.setUint32(10, 54, true);
  view.setUint32(14, 40, true); // DIB header size
  view.setInt32(18, outW, true);
  view.setInt32(22, outH, true);
  view.setUint16(26, 1, true); // planes
  view.setUint16(28, 24, true); // 24-bit RGB
  view.setUint32(34, pixelArraySize, true);
  for (let y = 0; y < outH; y++) {
    const srcRow = (outH - 1 - y) * outW * 4;
    const dstRow = 54 + y * rowSize;
    for (let x = 0; x < outW; x++) {
      const si = srcRow + x * 4;
      const di = dstRow + x * 3;
      bmp[di] = imgData.data[si + 2]; // B
      bmp[di + 1] = imgData.data[si + 1]; // G
      bmp[di + 2] = imgData.data[si]; // R
    }
  }
  const blob = new Blob([bmp], { type: 'image/bmp' });
  const dataUrl = await blobToDataUrl(blob);
  return {
    id: `util_bmp_${Date.now()}`,
    kind: 'photo',
    filename: `${baseName}.bmp`,
    mimeType: 'image/bmp',
    dataUrl,
    originalSizeBytes,
    finalSizeBytes: blob.size,
    width: outW,
    height: outH,
    summary: `${outW}×${outH} px · BMP`,
  };
}

/**
 * Calls server PDF-to-Images engine and optionally re-encodes to WEBP in-browser.
 */
export async function convertPdfToImagesViaServer(
  pdfDataUrl: string,
  originalName: string,
  format: 'png' | 'jpeg' | 'webp'
): Promise<{ files: UtilityFileOutput[]; totalPages: number }> {
  const serverFormat = format === 'jpeg' ? 'jpeg' : 'png';
  const res = await fetch(apiUrl('/api/utility/pdf-to-images'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      filename: originalName,
      base64: pdfDataUrl,
      format: serverFormat,
      dpi: 150,
      maxPages: 10,
    }),
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'PDF to image conversion failed');
  }

  const data = await res.json();
  const pages: Array<{
    pageNumber: number;
    filename: string;
    mimeType: string;
    sizeBytes: number;
    base64: string;
  }> = Array.isArray(data.pages) ? data.pages : [];

  const outputs: UtilityFileOutput[] = [];
  for (const p of pages) {
    let dataUrl = `data:${p.mimeType};base64,${p.base64}`;
    let finalBytes = p.sizeBytes;
    let filename = p.filename;
    let mimeType = p.mimeType;

    if (format === 'webp') {
      try {
        const img = await loadHtmlImage(dataUrl);
        const canvas = renderResizedCanvas(img, img.naturalWidth, img.naturalHeight, 'image/webp', 'contain');
        const webpBlob = await canvasToBlob(canvas, 'image/webp', 0.9);
        dataUrl = await blobToDataUrl(webpBlob);
        finalBytes = webpBlob.size;
        filename = filename.replace(/\.[^.]+$/, '.webp');
        mimeType = 'image/webp';
      } catch {
        // Keep PNG fallback if WebP encoding unavailable
      }
    }

    outputs.push({
      id: `util_pdfimg_${Date.now()}_${p.pageNumber}`,
      kind: 'photo',
      filename,
      mimeType,
      dataUrl,
      finalSizeBytes: finalBytes,
      pageCount: data.totalPages || pages.length,
      summary: `Page ${p.pageNumber}${pages.length > 1 ? ` of ${data.totalPages || pages.length}` : ''} · ${format.toUpperCase()}`,
    });
  }

  return { files: outputs, totalPages: data.totalPages || outputs.length };
}

/**
 * Calls server PDF-to-HTML / TXT / Markdown / JSON converter.
 */
export async function convertPdfToFormatViaServer(
  pdfDataUrl: string,
  originalName: string,
  targetFormat: 'html' | 'txt' | 'md' | 'json',
  extractedTextHint?: string
): Promise<UtilityFileOutput> {
  const res = await fetch(apiUrl('/api/utility/pdf-to-format'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      filename: originalName,
      base64: pdfDataUrl,
      targetFormat,
      extractedTextHint,
    }),
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || `PDF to ${targetFormat.toUpperCase()} conversion failed`);
  }

  const data = await res.json();
  return {
    id: `util_pdffmt_${Date.now()}`,
    kind: targetFormat === 'html' ? 'html' : 'document',
    filename: data.filename,
    mimeType: data.mimeType,
    dataUrl: `data:${data.mimeType};base64,${data.base64}`,
    originalSizeBytes: data.originalBytes,
    finalSizeBytes: data.finalBytes,
    pageCount: data.pageCount,
    summary: data.summary,
  };
}

/**
 * Converts any uploaded text/HTML/Markdown/CSV/JSON/Office document into PDF, HTML, TXT, MD, JSON, or CSV.
 */
export async function convertDocumentToFormat(
  source: { name: string; mimeType: string; size: number; dataUrl: string; textContent?: string },
  targetFormat: 'pdf' | 'html' | 'txt' | 'md' | 'json' | 'csv',
  options: { targetKb?: number; minKb?: number } = {}
): Promise<UtilityFileOutput> {
  const baseName =
    source.name.replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 44) || 'document';
  const lowerName = source.name.toLowerCase();
  const isHtmlInput = lowerName.endsWith('.html') || lowerName.endsWith('.htm') || source.mimeType.includes('html');

  let rawText = source.textContent || '';
  if (!rawText && source.dataUrl) {
    try {
      const resp = await fetch(source.dataUrl);
      rawText = await resp.text();
    } catch {
      rawText = '';
    }
  }

  if (targetFormat === 'pdf') {
    const res = await fetch(apiUrl('/api/utility/text-to-pdf'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        filename: source.name,
        content: rawText || '(Empty document)',
        isHtml: isHtmlInput,
        targetKb: options.targetKb,
        minKb: options.minKb,
      }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'Document to PDF conversion failed');
    }
    const data = await res.json();
    return {
      id: `util_docpdf_${Date.now()}`,
      kind: 'pdf',
      filename: data.filename,
      mimeType: 'application/pdf',
      dataUrl: `data:application/pdf;base64,${data.pdfBase64}`,
      originalSizeBytes: source.size || data.originalBytes,
      finalSizeBytes: data.finalBytes,
      targetSizeKb: data.targetKb,
      targetMet: Boolean(data.targetMet),
      summary: 'Converted to PDF',
    };
  }

  const escapeHtml = (s: string) =>
    s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  let outContent = rawText;
  let mimeType = 'text/plain;charset=utf-8';
  let kind: UtilityFileOutput['kind'] = 'document';
  let summary = `Converted to ${targetFormat.toUpperCase()}`;

  if (targetFormat === 'html') {
    kind = 'html';
    mimeType = 'text/html;charset=utf-8';
    const paragraphs = rawText
      .split(/\n{2,}/)
      .map((p) => p.trim())
      .filter(Boolean)
      .map((p) => `    <p>${escapeHtml(p).replace(/\n/g, '<br />')}</p>`)
      .join('\n');
    outContent = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(baseName)}</title>
  <style>
    body { margin: 0; padding: 32px 20px; font-family: system-ui, -apple-system, sans-serif; line-height: 1.65; background: #f8fafc; color: #0f172a; }
    article { max-width: 820px; margin: 0 auto; background: #fff; border-radius: 16px; padding: 28px 32px; box-shadow: 0 12px 32px -12px rgba(15,23,42,0.12); }
    h1 { margin-top: 0; font-size: 1.5rem; }
    p { margin: 10px 0; white-space: pre-wrap; word-break: break-word; }
  </style>
</head>
<body>
  <article>
    <h1>${escapeHtml(baseName)}</h1>
${paragraphs}
  </article>
</body>
</html>`;
    summary = 'Responsive HTML (.html)';
  } else if (targetFormat === 'json') {
    mimeType = 'application/json;charset=utf-8';
    const lines = rawText.split(/\r?\n/).filter((l) => l.trim().length > 0);
    if (lowerName.endsWith('.csv') && lines.length >= 2) {
      const headers = lines[0].split(',').map((h) => h.trim().replace(/^"|"$/g, ''));
      const rows = lines.slice(1).map((line) => {
        const cols = line.split(',').map((c) => c.trim().replace(/^"|"$/g, ''));
        const obj: Record<string, string> = {};
        headers.forEach((h, i) => {
          obj[h || `col_${i + 1}`] = cols[i] ?? '';
        });
        return obj;
      });
      outContent = JSON.stringify(rows, null, 2);
    } else {
      outContent = JSON.stringify({ filename: source.name, lines, content: rawText }, null, 2);
    }
    summary = 'Structured JSON (.json)';
  } else if (targetFormat === 'csv') {
    mimeType = 'text/csv;charset=utf-8';
    try {
      const parsed = JSON.parse(rawText);
      if (Array.isArray(parsed) && parsed.length > 0 && typeof parsed[0] === 'object' && parsed[0] !== null) {
        const keys = Array.from(new Set(parsed.flatMap((r) => Object.keys(r || {}))));
        const csvCell = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
        outContent = [
          keys.map(csvCell).join(','),
          ...parsed.map((row) => keys.map((k) => csvCell((row as Record<string, unknown>)[k])).join(',')),
        ].join('\n');
      }
    } catch {
      const lines = rawText.split(/\r?\n/).filter((l) => l.trim().length > 0);
      outContent = ['Line,Content', ...lines.map((l, i) => `${i + 1},"${l.replace(/"/g, '""')}"`)].join('\n');
    }
    summary = 'Spreadsheet CSV (.csv)';
  } else if (targetFormat === 'md') {
    mimeType = 'text/markdown;charset=utf-8';
    outContent = `# ${baseName}\n\n${rawText}`;
    summary = 'Markdown (.md)';
  } else {
    mimeType = 'text/plain;charset=utf-8';
    if (isHtmlInput) {
      outContent = rawText
        .replace(/<style[\s\S]*?<\/style>/gi, '')
        .replace(/<script[\s\S]*?<\/script>/gi, '')
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s{2,}/g, ' ')
        .trim();
    }
    summary = 'Plain Text (.txt)';
  }

  const blob = new Blob([outContent], { type: mimeType });
  const dataUrl = await blobToDataUrl(blob);
  return {
    id: `util_doc_${Date.now()}`,
    kind,
    filename: `${baseName}.${targetFormat}`,
    mimeType,
    dataUrl,
    originalSizeBytes: source.size || rawText.length,
    finalSizeBytes: blob.size,
    summary,
  };
}

/**
 * Downloads any UtilityFileOutput (PDF, Image, HTML, or Document) smoothly on both Web & Android APK.
 */
export async function downloadUtilityFile(file: UtilityFileOutput): Promise<void> {
  // Inside Android APK, save PDFs via native Android Downloads bridge when available
  if (
    file.kind === 'pdf' &&
    typeof window !== 'undefined' &&
    (window as any).NovaAndroidBridge?.saveBase64Pdf
  ) {
    const cleanBase64 = file.dataUrl.includes(',') ? file.dataUrl.split(',')[1] : file.dataUrl;
    const saved = (window as any).NovaAndroidBridge.saveBase64Pdf(cleanBase64, file.filename);
    if (saved) return;
  }

  const res = await fetch(file.dataUrl);
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = file.filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
