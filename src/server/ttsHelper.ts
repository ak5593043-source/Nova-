export type SpeechLanguageCode = 'hi' | 'hinglish' | 'en';

function speakableLatex(expr: string): string {
  return expr
    .replace(/\\(?:d|t)?frac\{([^{}]+)\}\{([^{}]+)\}/g, '$1 divided by $2')
    .replace(/\\sqrt\{([^{}]+)\}/g, 'square root of $1')
    .replace(/\^\{?2\}?/g, ' squared')
    .replace(/\^\{?3\}?/g, ' cubed')
    .replace(/\^\{?([^{}\s]+)\}?/g, ' to the power of $1')
    .replace(/\\pm\b/g, ' plus or minus ')
    .replace(/\\times\b/g, ' times ')
    .replace(/\\cdot\b/g, ' times ')
    .replace(/\\div\b/g, ' divided by ')
    .replace(/\\pi\b/g, ' pi ')
    .replace(/\\theta\b/g, ' theta ')
    .replace(/\\alpha\b/g, ' alpha ')
    .replace(/\\beta\b/g, ' beta ')
    .replace(/\\Delta\b/g, ' delta ')
    .replace(/\\leq?|\\le\b/g, ' less than or equal to ')
    .replace(/\\geq?|\\ge\b/g, ' greater than or equal to ')
    .replace(/\\neq?|\\ne\b/g, ' not equal to ')
    .replace(/\\approx\b/g, ' approximately ')
    .replace(/\\infty\b/g, ' infinity ')
    .replace(/\\text\{([^{}]+)\}/g, '$1')
    .replace(/\\[a-zA-Z]+/g, ' ')
    .replace(/[{}]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Strips markdown, code blocks, URLs, LaTeX, and internal action tags so Neural TTS speaks cleanly.
 */
export function cleanTextForSpeech(rawText: string): string {
  if (!rawText || typeof rawText !== 'string') return '';

  return rawText
    .replace(/\[PROMPT_BOX:\s*\{[\s\S]*?\}\s*\]/gi, ' ')
    .replace(/\[DAILY_ACTION:\s*\{[\s\S]*?\}\s*\]/gi, ' ')
    .replace(/\[ACTION:\s*\{[\s\S]*?\}\s*\]/gi, ' ')
    .replace(/\[PDF:\s*\{[\s\S]*?\}\s*\]/gi, ' ')
    .replace(/\[FOLLOWUPS:\s*\[[\s\S]*?\]\s*\]/gi, ' ')
    .replace(/\[PROMPT_BOX:\s*\{[\s\S]*$/gi, ' ')
    .replace(/\[DAILY_ACTION:\s*\{[\s\S]*$/gi, ' ')
    .replace(/\[ACTION:\s*\{[\s\S]*$/gi, ' ')
    .replace(/\[PDF:\s*\{[\s\S]*$/gi, ' ')
    .replace(/\[FOLLOWUPS:\s*\[[\s\S]*$/gi, ' ')
    .replace(/```[\s\S]*?```/g, ' code snippet ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\$\$([\s\S]*?)\$\$/g, (_m, expr) => {
      const spoken = speakableLatex(expr);
      return spoken && spoken.length <= 120 ? ` ${spoken} ` : ' formula ';
    })
    .replace(/\$([^$]+)\$/g, (_m, expr) => ` ${speakableLatex(expr)} `)
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/[*#_~>|]/g, ' ')
    .replace(/\r\n/g, '\n')
    .replace(/\n{2,}/g, '. ')
    .replace(/\n+\s*[-•]\s+/g, '. ')
    .replace(/\n+/g, ', ')
    .replace(/([.!?।])\s*\./g, '$1')
    .replace(/\s+/g, ' ')
    .replace(/\s+([,.;!?।])/g, '$1')
    .trim();
}

/**
 * Removes control characters and emojis while preserving Hindi Devanagari, English, and punctuation.
 */
export function sanitizeSpeechInput(text: string): string {
  return text
    .replace(/[\u0000-\u001F\u007F\u200B-\u200F\uFEFF]/g, ' ')
    .replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Splits long text on sentence boundaries so Neural TTS synthesizes cleanly with zero cutoffs.
 */
export function splitSpeechIntoChunks(
  text: string,
  maxChunkChars = 420,
  maxTotalChars = 24000
): string[] {
  const safe = sanitizeSpeechInput(text);
  if (!safe) return [];

  const clipped =
    safe.length > maxTotalChars
      ? safe.slice(0, maxTotalChars).replace(/[,;\s]+\S*$/, '').trim()
      : safe;

  const sentences = clipped.match(/[^.!?।\n]+[.!?।\n]*/g) || [clipped];
  const chunks: string[] = [];
  let current = '';

  for (const rawSentence of sentences) {
    const s = rawSentence.trim();
    if (!s) continue;

    if (s.length > maxChunkChars) {
      if (current) {
        chunks.push(current);
        current = '';
      }
      const words = s.split(/\s+/);
      let sub = '';
      for (const w of words) {
        if ((sub ? `${sub} ${w}` : w).length <= maxChunkChars) {
          sub = sub ? `${sub} ${w}` : w;
        } else {
          if (sub) chunks.push(sub);
          sub = w.length > maxChunkChars ? w.slice(0, maxChunkChars) : w;
        }
      }
      if (sub) current = sub;
      continue;
    }

    const candidate = current ? `${current} ${s}` : s;
    if (candidate.length <= maxChunkChars) {
      current = candidate;
    } else {
      if (current) chunks.push(current);
      current = s;
    }
  }

  if (current) chunks.push(current);
  return chunks.filter((c) => c.trim().length > 0);
}

/**
 * Detects Devanagari Hindi vs Roman Hinglish vs English.
 */
export function detectSpeechLanguage(text: string): SpeechLanguageCode {
  if (!text) return 'en';
  if (/[\u0900-\u097F]/.test(text)) {
    return 'hi';
  }
  const hasHinglishTokens =
    /\b(kya|hai|hain|batao|kaise|kaisa|kaisi|haan|nahi|nhi|mera|meri|mere|mujhe|hum|aap|tum|theek|shukriya|dost|namaste|achha|accha|karo|karna|raha|rahi|samajh|pyar|pyari|jaan|baba|yaar|sun|suno|dekho|bolo|banao|pdf|bhai|khol|likho|bhej|bhejo|teri|uska|iske)\b/i.test(
      text
    );
  return hasHinglishTokens ? 'hinglish' : 'en';
}
