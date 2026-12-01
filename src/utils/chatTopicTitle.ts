/**
 * Client-side instant conversation topic title extractor.
 * Avoids using raw first messages ("Hi", "bhai explain karo...") as chat titles;
 * derives a clean topic name immediately while allowing the server's final topicTitle
 * to refine it once the conversation topic is clear.
 */

const CASUAL_GREETING_ONLY_RE =
  /^(?:(?:hi+|hello+|hey+|hii+|namaste|namaskar|pranam|yo|bro|bhai|yaar|dost|nova|dear|good\s*(?:morning|afternoon|evening|night)|thanks?|thank\s*you|ok|okay|kaise\s*ho|kaisi\s*ho|kya\s*haal(?:\s*hai)?|how\s*are\s*you|what'?s\s*up|sup|who\s*are\s*you|tum\s*kaun\s*ho|hanji|haan|ji)[\s?!.,]*)+$/i;

const FILLER_PHRASES_RE =
  /\b(please|plz|pls|hey|hello|hi|hii|namaste|nova|bhai|bro|yaar|dost|sir|madam|mujhe|mujhko|mere\s*ko|explain\s*(?:karo|kijiye|me|about|in\s*detail)?|samjhao|samjha\s*do|samjhaiye|batao|bata\s*do|bataiye|batana|padhao|sikhao|dikhao|dikha\s*do|do\s+a|give\s+me|tell\s+me|show\s+me|can\s+you|could\s+you|i\s+want\s+to\s+know|what\s+is|what\s+are|who\s+is|how\s+to|kya\s+hai|kya\s+hota\s+hai|kaun\s+hai|kaise\s+kare|karo|karna\s+hai|chahiye|check\s+karo|search\s+karo|find\s+out|in\s+hindi|in\s+english|in\s+hinglish|hindi\s+mein|hindi\s+me|english\s+me|detail\s+me|detail\s+mein)\b|कृपया|मुझे|समझाओ|समझाइए|बताओ|बताइए|दिखाओ|क्या\s+है|कौन\s+है|कैसे\s+करें/gi;

const QUICK_NCERT_CHAPTERS: Record<string, string> = {
  '12:physics:1': 'Electric Charges & Fields',
  '12:physics:2': 'Electrostatic Potential',
  '12:physics:3': 'Current Electricity',
  '12:physics:4': 'Moving Charges & Magnetism',
  '12:physics:5': 'Magnetism and Matter',
  '12:physics:6': 'Electromagnetic Induction',
  '12:physics:7': 'Alternating Current',
  '12:physics:8': 'Electromagnetic Waves',
  '12:physics:9': 'Ray Optics',
  '12:physics:10': 'Wave Optics',
  '12:physics:11': 'Dual Nature of Radiation',
  '12:physics:12': 'Atoms',
  '12:physics:13': 'Nuclei',
  '12:physics:14': 'Semiconductor Electronics',
  '11:physics:11': 'Thermodynamics',
  '11:chemistry:2': 'Structure of Atom',
  '12:chemistry:2': 'Electrochemistry',
  '12:biology:5': 'Molecular Basis of Inheritance',
  '10:science:11': 'Electricity',
  '10:science:12': 'Magnetic Effects of Current',
};

function toTitleCase(input: string): string {
  const minor = new Set(['of', 'in', 'on', 'at', 'to', 'for', 'and', 'or', 'the', 'a', 'an', 'vs', 'with', 'under']);
  return input
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((word, idx) => {
      if (/^[A-Z0-9]{2,6}$/.test(word) || /[\u0900-\u097F]/.test(word) || /^₹/.test(word)) {
        return word;
      }
      const lower = word.toLowerCase();
      if (idx > 0 && minor.has(lower)) return lower;
      return lower.charAt(0).toUpperCase() + lower.slice(1);
    })
    .join(' ');
}

export function isGenericConversationTitle(title?: string | null): boolean {
  const t = String(title || '').trim().toLowerCase();
  return !t || t === 'new conversation' || t === 'new chat' || CASUAL_GREETING_ONLY_RE.test(t);
}

/**
 * Produces a concise topic-focused title from a user message.
 * If the message is just a greeting ("Hi", "Hello"), returns "New Conversation"
 * so the conversation gets named once a real topic is discussed.
 */
export function extractInstantTopicTitle(content: string): string {
  const raw = String(content || '').trim();
  if (!raw || CASUAL_GREETING_ONLY_RE.test(raw)) {
    return 'New Conversation';
  }

  // Fast NCERT Class + Subject + Chapter detection
  const clsMatch = /\b(?:class|kaksha|std)\s*(9|10|11|12)\b/i.exec(raw);
  const chMatch = /\b(?:chapter|ch\.?|adhyay)\s*(\d{1,2})\b/i.exec(raw);
  const subjMatch = /\b(physics|chemistry|biology|mathematics|maths|science)\b/i.exec(raw);
  if (clsMatch && chMatch && subjMatch) {
    const cls = clsMatch[1];
    const subjKey = subjMatch[1].toLowerCase() === 'maths' ? 'mathematics' : subjMatch[1].toLowerCase();
    const ch = chMatch[1];
    const verified = QUICK_NCERT_CHAPTERS[`${cls}:${subjKey}:${ch}`];
    const subjLabel = subjKey.charAt(0).toUpperCase() + subjKey.slice(1);
    if (verified) {
      return `Class ${cls} ${subjLabel}: ${verified}`.slice(0, 46);
    }
    return `Class ${cls} ${subjLabel} Ch ${ch}`;
  }

  // Strip conversational filler to isolate core topic words
  const cleaned = raw
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/[#*`_~>|()[\]{}?!.,;:"']+/g, ' ')
    .replace(FILLER_PHRASES_RE, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (cleaned.length >= 3) {
    const words = cleaned.split(/\s+/).slice(0, 6).join(' ');
    const titled = toTitleCase(words);
    return titled.length > 42 ? `${titled.slice(0, 39).trim()}...` : titled;
  }

  const fallback = raw.replace(/[#*`_>]/g, '').trim().split('\n')[0];
  return fallback.length > 40 ? `${fallback.slice(0, 37).trim()}...` : fallback;
}
