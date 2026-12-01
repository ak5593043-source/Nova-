export type GeminiImageAspectRatio = '1:1' | '16:9' | '9:16' | '4:3' | '3:4';

export interface ImageGenAnalysis {
  isImageGen: boolean;
  isEdit: boolean;
  model: 'gemini-3.1-flash-lite-image' | 'gemini-nano-banana-2.1';
  aspectRatio: GeminiImageAspectRatio;
  imageSize?: '1K' | '2K' | '4K';
  prompt: string;
}

const PDF_OR_CODE_EXCLUSION_RE =
  /\b(pdf|resume|document|notes\s+ka\s+pdf|html|css|javascript|typescript|react|python|code|component|gallery\s+code|svg\s+code|ascii\s+art|mermaid)\b/i;

const ANALYSIS_ONLY_EXCLUSION_RE =
  /\b(kya\s+likha|kya\s+hai|is\s+(?:image|photo|pic|picture)\s+(?:ko|me|mein)\s+(?:samjha|bata|read|padh|explain|solve|extract|ocr|describe)|describe\s+this|explain\s+this|analyze\s+this|analyse\s+this|what\s+is\s+in\s+this|read\s+this|solve\s+this|transcribe\s+this|ocr\b)/i;

// Direct image generation cues (English + Hindi + Hinglish)
const IMAGE_CREATE_PATTERNS: RegExp[] = [
  /\b(?:generate|create|make|draw|paint|sketch|render|design|produce|illustrate)\s+(?:an?\s+|me\s+an?\s+|my\s+|some\s+)?(?:[\w-]+\s+){0,4}(?:image|picture|photo|photograph|pic|illustration|artwork|painting|drawing|sketch|portrait|wallpaper|poster|logo|avatar|icon|banner|thumbnail|cartoon|anime|sticker|diagram)\b/i,
  /\b(?:image|picture|photo|pic|tasveer|tasvir|chitra|wallpaper|poster|logo|avatar|thumbnail|sketch|drawing|painting|portrait)\s+(?:banao|bana\s*do|banado|banaye|bana\s*de|create\s*karo|generate\s*karo|make\s*karo|draw\s*karo|nikal\s*do|de\s*do|dikhao|chahiye)\b/i,
  /\b(?:ek|mujhe|mere\s+liye|please|plz|zara)?\s*.*?\b(?:ki|ka|ke)\s+(?:image|photo|pic|picture|tasveer|tasvir|chitra|wallpaper|poster|logo|drawing|sketch|painting|portrait|cartoon|anime)\s+(?:banao|bana\s*do|banado|banaye|create|generate|draw|do)\b/i,
  /^(?:draw|paint|sketch|illustrate)\s+(?:a|an|me|the)\s+\S+/i,
  /(?:इमेज|फोटो|तस्वीर|चित्र|वॉलपेपर|पोस्टर|लोगो|पेंटिंग)\s*(?:बनाओ|बना\s*दो|बनाइए|बनाये|जेनरेट\s*करो|क्रिएट\s*करो)/i,
];

// Image editing cues when an image is attached
const IMAGE_EDIT_PATTERNS: RegExp[] = [
  /\b(?:edit|modify|change|replace|remove|erase|add|transform|convert|turn|restyle|enhance|retouch|colorize|upscale|make\s+it|put)\b/i,
  /\b(?:edit\s*karo|badal\s*do|change\s*karo|hata\s*do|remove\s*karo|add\s*karo|laga\s*do|jod\s*do|bana\s*do|style\s+me|anime\s+bana|cartoon\s+bana|background\s+(?:change|hata|badal|remove))\b/i,
  /(?:एडिट\s*करो|बदल\s*दो|हटा\s*दो|जोड़\s*दो|लगा\s*दो)/i,
];

function detectAspectRatio(text: string): GeminiImageAspectRatio {
  if (/\b16\s*[:x]\s*9\b|\b(?:widescreen|landscape|youtube\s*thumbnail|desktop\s*wallpaper|banner|cinematic\s*wide)\b/i.test(text)) {
    return '16:9';
  }
  if (/\b9\s*[:x]\s*16\b|\b(?:vertical|portrait\s*wallpaper|phone\s*wallpaper|mobile\s*wallpaper|reel|reels|story|stories|shorts)\b/i.test(text)) {
    return '9:16';
  }
  if (/\b4\s*[:x]\s*3\b/i.test(text)) {
    return '4:3';
  }
  if (/\b3\s*[:x]\s*4\b|\b(?:poster|book\s*cover|magazine\s*cover)\b/i.test(text)) {
    return '3:4';
  }
  return '1:1';
}

function detectImageQualityTier(text: string): {
  model: 'gemini-3.1-flash-lite-image' | 'gemini-nano-banana-2.1';
  imageSize?: '1K' | '2K' | '4K';
} {
  if (/\b4k\b|\bultra\s*hd\b/i.test(text)) {
    return { model: 'gemini-nano-banana-2.1', imageSize: '4K' };
  }
  if (/\b2k\b|\bhigh\s*res(?:olution)?\b/i.test(text)) {
    return { model: 'gemini-nano-banana-2.1', imageSize: '2K' };
  }
  return { model: 'gemini-3.1-flash-lite-image' };
}

/**
 * Detects whether the user's latest message is requesting Gemini image generation or image editing
 * purely from natural conversation (zero extra UI buttons required).
 */
export function analyzeImageGenTask(
  messages: Array<{ role: string; content?: string }>,
  hasAttachedImages = false
): ImageGenAnalysis {
  const defaultResult: ImageGenAnalysis = {
    isImageGen: false,
    isEdit: false,
    model: 'gemini-3.1-flash-lite-image',
    aspectRatio: '1:1',
    prompt: '',
  };

  if (!Array.isArray(messages) || messages.length === 0) {
    return defaultResult;
  }

  const lastMsg = messages[messages.length - 1];
  if (!lastMsg || lastMsg.role !== 'user') {
    return defaultResult;
  }

  const rawText = String(lastMsg.content || '')
    .replace(/\[ATTACHED (?:IMAGE|FILE):[\s\S]*$/i, '')
    .trim();

  if (!rawText || rawText.length < 4) {
    return defaultResult;
  }

  // Never hijack PDF generation, code writing, or image OCR/explanation queries
  if (PDF_OR_CODE_EXCLUSION_RE.test(rawText) || ANALYSIS_ONLY_EXCLUSION_RE.test(rawText)) {
    return defaultResult;
  }

  const isDirectCreate = IMAGE_CREATE_PATTERNS.some((re) => re.test(rawText));
  const isAttachedEdit = hasAttachedImages && IMAGE_EDIT_PATTERNS.some((re) => re.test(rawText));

  if (!isDirectCreate && !isAttachedEdit) {
    return defaultResult;
  }

  const aspectRatio = detectAspectRatio(rawText);
  const tier = detectImageQualityTier(rawText);

  return {
    isImageGen: true,
    isEdit: isAttachedEdit && !isDirectCreate,
    model: tier.model,
    aspectRatio,
    ...(tier.imageSize ? { imageSize: tier.imageSize } : {}),
    prompt: rawText,
  };
}
