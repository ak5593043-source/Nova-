/**
 * Stream-safe parser for structured interactive follow-up suggestions:
 *   [FOLLOWUPS:["Suggestion 1","Suggestion 2","Suggestion 3"]]
 *
 * Strips both complete and in-progress trailing `[FOLLOWUPS:` blocks so raw markup
 * never flashes in the UI during live SSE streaming / typewriter animation.
 */

const SKIP_LIKE_RE = /^(skip|skip for now|no thanks|dismiss|nothing|nahi|chhodo|rehne do)$/i;

export interface ParsedFollowUps {
  cleanText: string;
  followUps: string[];
}

export function extractFollowUpsPayload(rawText: string): ParsedFollowUps {
  if (!rawText) return { cleanText: '', followUps: [] };

  let cleanText = rawText;
  let followUps: string[] = [];

  // 1. Match complete [FOLLOWUPS:[...]] block (supports optional whitespace/newlines inside brackets too)
  const completeRegex = /\n?\s*\[\s*FOLLOWUPS\s*:\s*(\[[\s\S]*?\])\s*\]\s*/gi;
  let match: RegExpExecArray | null;
  let lastParsed: string[] = [];

  while ((match = completeRegex.exec(rawText)) !== null) {
    try {
      const parsed = JSON.parse(match[1]);
      if (Array.isArray(parsed)) {
        lastParsed = parsed
          .filter((item): item is string => typeof item === 'string')
          .map((item) => item.replace(/^["'\s•\-–—]+|["'\s]+$/g, '').trim())
          .filter((item) => item.length >= 3 && item.length <= 95 && !SKIP_LIKE_RE.test(item));
      }
    } catch {
      // Fallback: extract quoted strings if JSON had minor trailing comma
      const quoted = [...match[1].matchAll(/"([^"]{3,95})"/g)]
        .map((m) => m[1].trim())
        .filter((item) => !SKIP_LIKE_RE.test(item));
      if (quoted.length > 0) {
        lastParsed = quoted;
      }
    }
  }

  if (lastParsed.length > 0) {
    const seen = new Set<string>();
    followUps = lastParsed.filter((s) => {
      const key = s.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    }).slice(0, 3);
  }

  cleanText = cleanText.replace(completeRegex, '\n');

  // 2. While streaming, strip any partial trailing `[FOLLOWUPS:...` or `[ FOLLOWU` prefix
  const partialIdx = cleanText.search(/\[\s*FOLLOWU(?:P(?:S(?:\s*:[\s\S]*)?)?)?$/i);
  if (partialIdx !== -1) {
    cleanText = cleanText.slice(0, partialIdx);
  }

  return {
    cleanText: cleanText.trimEnd(),
    followUps,
  };
}

export type FollowUpLanguage = 'en' | 'hi' | 'hinglish';

const DEVANAGARI_RE = /[\u0900-\u097F]/;
const HINGLISH_HINT_RE =
  /\b(batao|dikhao|karo|kya|hai|hain|mein|me|ke|ki|ka|andar|chahiye|lena|best\s+\w+\s+batao|kaunsa|kaunsi|samjhao|kaise|yaar|bhai|mera|meri|aaj|khabar)\b/i;

export function detectFollowUpLanguage(userText: string): FollowUpLanguage {
  const s = String(userText || '').trim();
  if (DEVANAGARI_RE.test(s)) return 'hi';
  if (HINGLISH_HINT_RE.test(s)) return 'hinglish';
  return 'en';
}

export interface FallbackFollowUpOptions {
  userQuery: string;
  mode: 'product' | 'news' | 'web' | 'coding' | 'math' | 'general';
  budgetInr?: number;
  previousSuggestions?: string[];
  assistantReplyLength: number;
}

/**
 * Generates diverse, context-aware fallback follow-up suggestions only when
 * the model didn't emit a `[FOLLOWUPS:[...]]` block on a substantive answer.
 */
export function buildFallbackFollowUps(options: FallbackFollowUpOptions): string[] {
  const { userQuery, mode, budgetInr, previousSuggestions = [], assistantReplyLength } = options;
  if (assistantReplyLength < 70) return [];

  const lang = detectFollowUpLanguage(userQuery);
  const prevSet = new Set(previousSuggestions.map((s) => s.toLowerCase().trim()));

  let pool: string[] = [];

  if (mode === 'product') {
    const lowerBudget = budgetInr && budgetInr >= 400 ? Math.max(200, Math.round((budgetInr * 0.75) / 100) * 100) : null;
    if (lang === 'hi') {
      pool = [
        'इन प्रोडक्ट्स का तुलनात्मक चार्ट दिखाओ',
        lowerBudget ? `₹${lowerBudget.toLocaleString('en-IN')} के अंदर विकल्प दिखाओ` : 'और बेहतर विकल्प दिखाओ',
        'बेस्ट डील और डिस्काउंट ढूंढो',
        'सिर्फ Flipkart या Amazon के टॉप रेटेड दिखाओ',
      ];
    } else if (lang === 'hinglish') {
      pool = [
        'In products ka comparison karo',
        lowerBudget ? `₹${lowerBudget.toLocaleString('en-IN')} ke andar dikhao` : 'Better options dikhao',
        'Best deal find karo',
        'Pros aur cons detail me batao',
      ];
    } else {
      pool = [
        'Compare these top picks side-by-side',
        lowerBudget ? `Show options under ₹${lowerBudget.toLocaleString('en-IN')}` : 'Show better alternatives',
        'Find the best current deal',
        'Which one is most durable long-term?',
      ];
    }
  } else if (mode === 'news') {
    if (lang === 'hi') {
      pool = [
        'पहली खबर विस्तार से बताओ',
        'टेक्नोलॉजी और AI की ताज़ा खबरें दिखाओ',
        'बिज़नेस और मार्केट अपडेट बताओ',
      ];
    } else if (lang === 'hinglish') {
      pool = [
        'Top story ko detail me samjhao',
        'Tech aur AI ki latest news batao',
        'Sports aur cricket updates dikhao',
      ];
    } else {
      pool = [
        'Explain the top story in detail',
        'Show latest Tech & AI headlines',
        'Give me today’s Business & Market news',
      ];
    }
  } else if (mode === 'coding') {
    if (lang === 'hinglish') {
      pool = [
        'Is code ko optimize aur edge cases handle karo',
        'Iske liye unit tests likh do',
        'Step-by-step samjhao ye kaise kaam karta hai',
      ];
    } else {
      pool = [
        'Optimize this and handle edge cases',
        'Write unit tests for this code',
        'Explain how this works step-by-step',
      ];
    }
  } else if (mode === 'web') {
    if (lang === 'hinglish') {
      pool = [
        'Isko aur detail me samjhao',
        'Iske alternatives compare karo',
        'Key takeaways short me do',
      ];
    } else {
      pool = [
        'Dive deeper into the key details',
        'Compare the main alternatives',
        'Summarize the top 3 takeaways',
      ];
    }
  } else {
    return [];
  }

  return pool.filter((s) => !prevSet.has(s.toLowerCase())).slice(0, 3);
}
