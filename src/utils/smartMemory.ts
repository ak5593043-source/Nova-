import type { Conversation, SmartMemoryCategory, SmartMemoryItem, UserSettings } from '../types/chat.ts';

export const MAX_MEMORIES = 200;
export const MAX_MEMORY_LENGTH = 20000;

const STOP_WORDS = new Set([
  'the', 'is', 'am', 'are', 'was', 'were', 'be', 'been', 'being', 'a', 'an', 'and', 'or', 'but',
  'if', 'then', 'else', 'when', 'at', 'by', 'for', 'with', 'about', 'against', 'between', 'into',
  'through', 'during', 'before', 'after', 'above', 'below', 'to', 'from', 'up', 'down', 'in', 'out',
  'on', 'off', 'over', 'under', 'again', 'further', 'once', 'here', 'there', 'where', 'why', 'how',
  'all', 'any', 'both', 'each', 'few', 'more', 'most', 'other', 'some', 'such', 'no', 'nor', 'not',
  'only', 'own', 'same', 'so', 'than', 'too', 'very', 'can', 'will', 'just', 'should', 'now', 'my',
  'me', 'i', 'you', 'your', 'we', 'our', 'it', 'its', 'this', 'that', 'these', 'those', 'what',
  'which', 'who', 'whom', 'kya', 'hai', 'hain', 'ho', 'hun', 'hoon', 'mein', 'me', 'ka', 'ki', 'ke',
  'ko', 'se', 'par', 'aur', 'ya', 'bhi', 'nahi', 'nahin', 'please', 'plz', 'tell', 'explain',
]);

// Sensitive information detector: never automatically save passwords, OTPs, credit cards, API keys, SSN/Aadhaar
const SENSITIVE_PATTERNS: RegExp[] = [
  /\b(password|passwd|passcode|pin\s*code|atm\s*pin|cvv|cvc|otp|secret\s*key|private\s*key|api[_\s-]?key|access[_\s-]?token|bearer\s+[a-z0-9._-]+)\b/i,
  /\b(sk-[a-zA-Z0-9]{16,}|gsk_[a-zA-Z0-9]{16,}|AIza[0-9A-Za-z_-]{20,}|ghp_[a-zA-Z0-9]{20,})\b/,
  /\b(?:\d[ -]*?){13,19}\b/, // Credit/debit card numbers
  /\b\d{3}-\d{2}-\d{4}\b/, // SSN
  /\b\d{4}\s\d{4}\s\d{4}\b/, // 12-digit Aadhaar pattern
];

export function containsSensitiveInfo(text: string): boolean {
  const clean = String(text || '').trim();
  if (!clean) return false;
  return SENSITIVE_PATTERNS.some((re) => re.test(clean));
}

export function normalizeMemoryText(text: string): string {
  return String(text || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function tokenizeForRelevance(text: string): string[] {
  const norm = normalizeMemoryText(text);
  if (!norm) return [];
  return norm
    .split(' ')
    .filter((w) => w.length >= 2 && !STOP_WORDS.has(w));
}

export function computeTextSimilarity(a: string, b: string): number {
  const normA = normalizeMemoryText(a);
  const normB = normalizeMemoryText(b);
  if (!normA || !normB) return 0;
  if (normA === normB) return 1;
  if (normA.includes(normB) || normB.includes(normA)) {
    const ratio = Math.min(normA.length, normB.length) / Math.max(normA.length, normB.length);
    if (ratio >= 0.65) return Math.max(0.8, ratio);
  }

  const tokensA = new Set(tokenizeForRelevance(normA));
  const tokensB = new Set(tokenizeForRelevance(normB));
  if (tokensA.size === 0 || tokensB.size === 0) return 0;

  let intersection = 0;
  for (const t of tokensA) {
    if (tokensB.has(t)) intersection++;
  }
  const union = tokensA.size + tokensB.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

export function inferMemoryCategory(text: string): SmartMemoryCategory {
  const lower = text.toLowerCase();
  if (/\b(always|never|format|bullet|concise|brief|short|detailed|reply in|respond in|don't|do not|hamesha)\b/i.test(lower)) {
    return 'instruction';
  }
  if (/\b(hinglish|hindi|english|casual|formal|tone|style|language|bhasha)\b/i.test(lower)) {
    return 'style';
  }
  if (/\b(working on|building|project|startup|app|website|thesis|exam|preparing for|studying|course|deadline)\b/i.test(lower)) {
    return 'project';
  }
  if (/\b(prefer|like|love|favorite|favourite|hate|dislike|pasand)\b/i.test(lower)) {
    return 'preference';
  }
  return 'fact';
}

export function createSmartMemoryId(): string {
  return `mem_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

/**
 * Migrates legacy string[] memories into structured SmartMemoryItem[] while deduplicating.
 */
export function normalizeSmartMemories(
  smartMemories?: SmartMemoryItem[],
  legacyMemories?: string[]
): SmartMemoryItem[] {
  let result: SmartMemoryItem[] = [];

  if (Array.isArray(smartMemories)) {
    for (const item of smartMemories) {
      if (!item || typeof item.content !== 'string' || !item.content.trim()) continue;
      result = upsertSmartMemory(result, {
        id: item.id,
        content: item.content,
        category: item.category || inferMemoryCategory(item.content),
        pinned: Boolean(item.pinned),
        autoExtracted: Boolean(item.autoExtracted),
        createdAt: typeof item.createdAt === 'number' ? item.createdAt : Date.now(),
        updatedAt: typeof item.updatedAt === 'number' ? item.updatedAt : Date.now(),
      }).memories;
    }
  }

  if (Array.isArray(legacyMemories)) {
    for (const raw of legacyMemories) {
      if (typeof raw !== 'string' || !raw.trim()) continue;
      result = upsertSmartMemory(result, {
        content: raw.trim(),
        category: inferMemoryCategory(raw),
      }).memories;
    }
  }

  return result.slice(0, MAX_MEMORIES);
}

export interface UpsertMemoryInput {
  id?: string;
  content: string;
  category?: SmartMemoryCategory;
  pinned?: boolean;
  autoExtracted?: boolean;
  createdAt?: number;
  updatedAt?: number;
}

export interface UpsertMemoryResult {
  memories: SmartMemoryItem[];
  saved: SmartMemoryItem | null;
  action: 'added' | 'merged' | 'updated' | 'rejected_sensitive' | 'rejected_empty';
}

/**
 * Adds or updates a Smart Memory item with automatic duplicate detection & merging.
 * Rejects sensitive credentials automatically when `autoExtracted` is true.
 */
export function upsertSmartMemory(
  existing: SmartMemoryItem[],
  input: UpsertMemoryInput
): UpsertMemoryResult {
  // Preserve intentional line breaks in long personalization notes while normalizing stray whitespace
  const cleanContent = String(input.content || '')
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, MAX_MEMORY_LENGTH);
  if (!cleanContent) {
    return { memories: existing, saved: null, action: 'rejected_empty' };
  }

  if (containsSensitiveInfo(cleanContent)) {
    return { memories: existing, saved: null, action: 'rejected_sensitive' };
  }

  const now = input.updatedAt ?? Date.now();
  const category = input.category || inferMemoryCategory(cleanContent);

  // Explicit ID edit
  if (input.id) {
    const idx = existing.findIndex((m) => m.id === input.id);
    if (idx !== -1) {
      const updated: SmartMemoryItem = {
        ...existing[idx],
        content: cleanContent,
        category,
        pinned: input.pinned ?? existing[idx].pinned,
        updatedAt: now,
      };
      const next = [...existing];
      next[idx] = updated;
      return { memories: next, saved: updated, action: 'updated' };
    }
  }

  // Automatic duplicate / near-duplicate detection & merge
  let bestIdx = -1;
  let bestSim = 0;
  for (let i = 0; i < existing.length; i++) {
    const sim = computeTextSimilarity(existing[i].content, cleanContent);
    if (sim > bestSim) {
      bestSim = sim;
      bestIdx = i;
    }
  }

  if (bestIdx !== -1 && bestSim >= 0.68) {
    const prev = existing[bestIdx];
    // Keep the richer / newer phrasing on merge
    const mergedContent =
      cleanContent.length >= prev.content.length * 0.85 ? cleanContent : prev.content;
    const merged: SmartMemoryItem = {
      ...prev,
      content: mergedContent,
      category: input.category || prev.category,
      pinned: input.pinned ?? prev.pinned,
      updatedAt: now,
    };
    const next = [...existing];
    next[bestIdx] = merged;
    return { memories: next, saved: merged, action: 'merged' };
  }

  const created: SmartMemoryItem = {
    id: input.id || createSmartMemoryId(),
    content: cleanContent,
    category,
    pinned: Boolean(input.pinned),
    autoExtracted: Boolean(input.autoExtracted),
    createdAt: input.createdAt ?? now,
    updatedAt: now,
  };

  const next = [created, ...existing].slice(0, MAX_MEMORIES);
  return { memories: next, saved: created, action: 'added' };
}

/**
 * Lightweight, deterministic zero-API-call extractor for explicit user memory statements.
 * Only triggers on clear personal instructions, preferences, or active project declarations.
 */
export function extractCandidateMemoryFromMessage(
  userText: string
): { content: string; category: SmartMemoryCategory } | null {
  const clean = String(userText || '').trim();
  if (clean.length < 10 || clean.length > 4000) return null;
  if (containsSensitiveInfo(clean)) return null;

  // Explicit "remember that..." / "yaad rakhna..."
  const explicitMatch = clean.match(
    /^(?:please\s+)?(?:remember(?:\s+that)?|keep in mind(?:\s+that)?|save to memory:?|yaad rakhna(?:\s+ki)?|yaad rakho(?:\s+ki)?)\s+(.+)$/i
  );
  if (explicitMatch && explicitMatch[1].trim().length >= 6) {
    const fact = explicitMatch[1].trim().replace(/[.!?]+$/, '');
    return { content: fact, category: inferMemoryCategory(fact) };
  }

  // Personal project / ongoing work declaration
  const projectMatch = clean.match(
    /\b(?:i am|i'm|main|mai)\s+(?:currently\s+)?(?:working on|building|developing|preparing for|studying for)\s+([^.!?\n]{5,140})/i
  );
  if (projectMatch) {
    const fact = `User is ${projectMatch[0].replace(/^(i am|i'm|main|mai)\s+/i, '').trim()}`;
    return { content: fact, category: 'project' };
  }

  // Persistent style / language instruction
  const styleMatch = clean.match(
    /\b(?:always|hamesha)\s+(?:reply|respond|answer|talk|explain|write)\s+(?:in|with|using)\s+([^.!?\n]{3,100})/i
  );
  if (styleMatch) {
    const fact = styleMatch[0].trim();
    return { content: fact, category: 'instruction' };
  }

  // Name / role introduction ("My name is ..." / "Mera naam ... hai")
  const nameMatch = clean.match(
    /^(?:my name is|call me|mera naam)\s+([a-zA-Z\u0900-\u097F][a-zA-Z\u0900-\u097F\s]{1,35}?)(?:\s+hai)?[.!]?$/i
  );
  if (nameMatch && nameMatch[1].trim().length >= 2) {
    return { content: `User's name is ${nameMatch[1].trim()}`, category: 'fact' };
  }

  // Natural Hinglish/English style preferences ("mujhse short me baat karo", "talk like a friend")
  if (
    /\b(?:short\s+(?:mein|me)\s+(?:baat|reply|jawab|batao|samjhao)|keep\s+(?:your\s+)?(?:replies|answers)\s+(?:short|brief|concise)|give\s+short\s+answers)\b/i.test(
      clean
    )
  ) {
    return { content: 'Always keep replies short, crisp, and concise.', category: 'instruction' };
  }
  if (
    /\b(?:talk\s+(?:to\s+me\s+)?like\s+a\s+friend|be\s+my\s+friend|dost\s+ki\s+tarah\s+baat\s+kar(?:o|na)|friendly\s+tone\s+(?:mein|me)\s+baat)\b/i.test(
      clean
    )
  ) {
    return { content: 'Talk in a warm, casual, friendly companion tone.', category: 'style' };
  }
  if (
    /\b(?:simple\s+(?:language|words|bhasha)\s+(?:mein|me)\s+(?:samjhao|batao|baat)|explain\s+(?:in\s+)?simple\s+(?:terms|words|language))\b/i.test(
      clean
    )
  ) {
    return { content: 'Always explain concepts in simple, easy-to-understand language.', category: 'style' };
  }

  return null;
}

export interface LearnedLanguagePreference {
  language: UserSettings['language'];
  label: string;
  memoryNote: string;
}

const AUTO_LEARNED_LANG_MEMORY_PREFIX = 'Preferred conversation language:';

// One-off translation/question phrases that should NOT permanently change NOVA's language
const TRANSLATION_EXCLUSION_RE =
  /\b(translate|translation|anuvad|anuvaad|meaning\s+in|kya\s+bolte\s+hain|kya\s+kehte\s+hain|how\s+do\s+you\s+say|write\s+(?:a|an|this)\s+(?:essay|letter|email|poem|story|paragraph|application|speech))\b|अनुवाद|का\s*मतलब/i;

/**
 * Self-learning language preference detector (0 extra API calls).
 * Detects natural English, Hinglish, and Hindi instructions like:
 * - "Mujhse English mein baat karna" / "English me baat karo" / "Talk to me in English"
 * - "Ab se Hindi mein reply dena" / "मुझसे हिंदी में बात करना"
 * - "Hinglish mein baat karo"
 * - "Auto language kar do" / "Match my language"
 * Persists automatically across future messages and new conversations!
 */
export function extractLearnedLanguagePreference(
  userText: string
): LearnedLanguagePreference | null {
  const clean = String(userText || '').trim();
  if (clean.length < 6 || clean.length > 500) return null;
  if (TRANSLATION_EXCLUSION_RE.test(clean)) return null;

  // 1. Switch back to Auto language matching
  if (
    /\b(?:auto\s+language|match\s+my\s+language|speak\s+in\s+(?:any|my)\s+language|jaise\s+main\s+(?:bolu|likhu)\s+waise\s+(?:baat|reply)|reset\s+language)\b/i.test(
      clean
    )
  ) {
    return {
      language: 'auto',
      label: 'Auto (Match your language)',
      memoryNote: `${AUTO_LEARNED_LANG_MEMORY_PREFIX} Auto-match the user's language (English, Hindi, or Hinglish).`,
    };
  }

  // Must express an intent about how NOVA should talk/speak/reply/chat/communicate
  const hasTalkIntent =
    /\b(?:talk|speak|reply|respond|answer|chat|converse|communicate|switch|use\s+only|only\s+(?:in\s+)?|from\s+now\s+on|next\s+time|always|hamesha|baat\s*kar(?:o|na|iye|oge|ogi)?|bol(?:o|na|iye)?|jawab\s*d(?:o|ena)|reply\s*(?:karo|karna|do|dena)|batana|likh(?:o|na))\b|बात\s*कर(?:ो|ना|ें|िए)?|बोल(?:ो|ना|ें|िए)?|जवाब\s*द(?:ो|ेना|ें)|रिप्लाई\s*कर(?:ो|ना)?|हमेशा|अब\s*से/i.test(
      clean
    );

  if (!hasTalkIntent) return null;

  // Check Hinglish first (before Hindi/English because "hinglish" contains "english"-like tokens)
  if (/\bhinglish\b|हिंग्लिश|हिंगलिश/i.test(clean)) {
    return {
      language: 'hinglish',
      label: 'Hinglish',
      memoryNote: `${AUTO_LEARNED_LANG_MEMORY_PREFIX} Always talk and reply to the user in natural Hinglish.`,
    };
  }

  // Check English
  if (
    /\b(?:english|angrezi|angreji|inglish)\b|इंग्लिश|अंग्रेजी|अंग्रेज़ी/i.test(clean) &&
    !/\b(?:not\s+in\s+english|english\s+(?:mat|nahi|nahin)|don't\s+(?:talk|speak|reply)\s+in\s+english)\b/i.test(
      clean
    )
  ) {
    return {
      language: 'en',
      label: 'English',
      memoryNote: `${AUTO_LEARNED_LANG_MEMORY_PREFIX} Always talk and reply to the user in clear, natural English.`,
    };
  }

  // Check Hindi
  if (
    /\b(?:hindi|shuddh\s+hindi)\b|हिंदी|हिन्दी/i.test(clean) &&
    !/\b(?:not\s+in\s+hindi|hindi\s+(?:mat|nahi|nahin)|don't\s+(?:talk|speak|reply)\s+in\s+hindi)\b/i.test(
      clean
    )
  ) {
    return {
      language: 'hi',
      label: 'Hindi (हिंदी)',
      memoryNote: `${AUTO_LEARNED_LANG_MEMORY_PREFIX} Always talk and reply to the user in fluent Hindi (Devanagari).`,
    };
  }

  return null;
}

/**
 * Replaces any existing auto-learned language memory with the latest learned preference
 * so previous language choices never conflict with new ones.
 */
export function upsertLearnedLanguageMemory(
  existing: SmartMemoryItem[],
  learned: LearnedLanguagePreference
): UpsertMemoryResult {
  const existingLangItem = existing.find((m) =>
    m.content.startsWith(AUTO_LEARNED_LANG_MEMORY_PREFIX)
  );
  return upsertSmartMemory(existing, {
    id: existingLangItem?.id,
    content: learned.memoryNote,
    category: 'instruction',
    pinned: true,
    autoExtracted: true,
  });
}

/**
 * Context-based relevant memory retrieval:
 * - Always includes pinned memories and style/instruction memories (up to cap).
 * - Boosts all personal profile facts whenever the user asks about themselves or their personalization.
 * - Ranks remaining memories by token overlap with the current query + recency.
 */
const SELF_PROFILE_QUERY_RE =
  /\b(about\s*me|know\s+about\s+me|who\s+am\s+i|my\s+name|my\s+profile|my\s+preferences?|my\s+personalization|my\s+memory|what\s+do\s+you\s+remember|mere\s*bare\s*me|mere\s*baare\s*mein|mera\s*naam|meri\s*memory|personalization|yaad\s*hai)\b|मेरे\s*बारे\s*में|मेरा\s*नाम|क्या\s*याद\s*है/i;

export function retrieveRelevantMemories(
  memories: SmartMemoryItem[],
  query: string,
  maxCount = 20
): SmartMemoryItem[] {
  if (!Array.isArray(memories) || memories.length === 0) return [];
  const queryTokens = new Set(tokenizeForRelevance(query));
  const isSelfProfileQuery = SELF_PROFILE_QUERY_RE.test(query);

  const scored = memories.map((m) => {
    let score = 0;
    if (m.pinned) score += 100;
    if (m.category === 'instruction' || m.category === 'style') score += 45;
    if (m.category === 'fact') score += isSelfProfileQuery ? 60 : 24;
    if (m.category === 'preference' || m.category === 'project') {
      score += isSelfProfileQuery ? 48 : 18;
    }

    const memTokens = tokenizeForRelevance(m.content);
    let matches = 0;
    for (const t of memTokens) {
      if (queryTokens.has(t)) matches++;
    }
    if (matches > 0) {
      score += 24 + matches * 16;
    }

    // Gentle recency boost
    const ageHours = Math.max(0, (Date.now() - (m.updatedAt || 0)) / (1000 * 60 * 60));
    score += Math.max(0, 6 - ageHours / 48);

    return { item: m, score };
  });

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, maxCount).map((s) => s.item);
}

/**
 * Retrieves concise relevant snippets from previous NON-LOCKED, NON-ACTIVE conversations
 * so NOVA maintains continuity across ongoing projects without mixing temporary chats blindly.
 */
export function retrieveRelevantPastChatContext(
  conversations: Conversation[],
  activeConversationId: string | null,
  query: string,
  maxSnippets = 3
): string[] {
  const queryTokens = new Set(tokenizeForRelevance(query));
  if (queryTokens.size < 2) return [];

  const candidates: Array<{ score: number; snippet: string }> = [];

  for (const conv of conversations) {
    if (conv.id === activeConversationId || conv.locked || conv.archived) continue;
    if (!conv.messages || conv.messages.length === 0) continue;

    const titleTokens = tokenizeForRelevance(conv.title || '');
    let titleMatches = 0;
    for (const t of titleTokens) {
      if (queryTokens.has(t)) titleMatches++;
    }

    // Inspect recent user messages in that conversation
    const recentUserMsgs = conv.messages
      .filter((m) => m.role === 'user' && m.content && !m.error)
      .slice(-4);

    let bestMsgScore = 0;
    let bestMsgText = '';
    for (const m of recentUserMsgs) {
      const mTokens = tokenizeForRelevance(m.content);
      let overlap = 0;
      for (const t of mTokens) {
        if (queryTokens.has(t)) overlap++;
      }
      if (overlap > bestMsgScore) {
        bestMsgScore = overlap;
        bestMsgText = m.content.replace(/\s+/g, ' ').trim().slice(0, 140);
      }
    }

    const totalScore = titleMatches * 2 + bestMsgScore;
    if (totalScore >= 2 && bestMsgText) {
      candidates.push({
        score: totalScore,
        snippet: `Past chat "${conv.title.slice(0, 50)}": ${bestMsgText}`,
      });
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  return candidates.slice(0, maxSnippets).map((c) => c.snippet);
}
