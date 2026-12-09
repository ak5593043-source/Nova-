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
      kind: 'pdf-compress';
      targetKb: number;
      minKb?: number;
    }
  | {
      kind: 'images-to-pdf';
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
 * Photo Resize / Compress, PDF Target-KB Compress, or Photo-to-PDF conversion.
 */
export function detectMediaUtilityRequest(
  prompt: string,
  context: { hasPdf: boolean; hasImage: boolean }
): MediaUtilityIntent | null {
  const text = (prompt || '').trim();
  if (!text) return null;

  const { targetKb, minKb } = parseTargetSizeKb(text);
  const dims = parsePhotoDimensions(text);
  const mentionsPdf = /\bpdf\b|पीडीएफ|पीडीऍफ़/i.test(text);
  const mentionsImage =
    /\b(photo|image|pic|picture|img|jpg|jpeg|png|webp|signature|sign|passport|selfie|tasveer|फोटो|इमेज|तस्वीर)\b/i.test(
      text
    );
  const mentionsResizeOrCompress =
    /\b(resize|resizing|compress|reduce|shrink|smaller|chhota|chota|kam\s*kar|kam\s*karo|size\s*(?:kam|change|set|kar|karo|banao)|crop|convert|format|kb\s*(?:ka|ke|ki|me|mein|tak|under|andar)?|mb\s*(?:ka|ke|ki|me|mein|tak|under|andar)?|passport\s*size)\b|साइज\s*कम|कंप्रेस|रीसाइज/i.test(
      text
    );

  // 1. Photo(s) to PDF conversion (with optional target KB)
  const wantsImageToPdf =
    context.hasImage &&
    mentionsPdf &&
    (/\b(photo|image|pic|picture|img|is\s*ka|iska|in\s*ka|inka|convert|bana|banao|create|make)\b/i.test(text) &&
      (!context.hasPdf || mentionsImage));

  if (wantsImageToPdf) {
    return {
      kind: 'images-to-pdf',
      targetKb,
      minKb,
    };
  }

  // 2. Uploaded PDF compression / target-KB resizing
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

  // 3. Photo resizing / target-KB compression / format conversion
  if (
    context.hasImage &&
    !mentionsPdf &&
    (Boolean(dims.widthPx || dims.heightPx) || Boolean(targetKb) || mentionsResizeOrCompress)
  ) {
    let format: 'image/jpeg' | 'image/png' | 'image/webp' = 'image/jpeg';
    if (/\bpng\b/i.test(text)) format = 'image/png';
    else if (/\bwebp\b/i.test(text)) format = 'image/webp';

    // Default to cover-crop when both exact WxH are given (like passport 3.5x4.5cm), unless user says "fit"/"no crop"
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
 * Downloads any UtilityFileOutput (PDF or resized Photo) smoothly on both Web & Android APK.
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
