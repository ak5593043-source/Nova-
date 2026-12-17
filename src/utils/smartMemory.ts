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
  'karo', 'karna', 'batao', 'bata', 'samjhao', 'mujhe', 'mera', 'meri', 'mere', 'aap', 'tum',
  'hum', 'yeh', 'woh', 'kaise', 'kab', 'kahan', 'kyun', 'kyunki', 'chahiye', 'wala', 'wali',
  'wale', 'tha', 'thi', 'hoga', 'hogi', 'kar', 'diya', 'hua', 'hui', 'kuch', 'bahut', 'abhi',
  'aaj', 'kal', 'sab', 'help', 'want', 'need', 'about', 'with', 'from', 'have', 'that', 'this',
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
    return result.slice(0, MAX_MEMORIES);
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

const PROJECT_INTENT_QUERY_RE =
  /\b(project|task|deadline|milestone|roadmap|bug|deploy|build|sprint|progress|plan|app|code|architecture|next\s+step|yojana|kaam)\b/i;

function extractTokenBigrams(tokens: string[]): Set<string> {
  const bigrams = new Set<string>();
  for (let i = 0; i < tokens.length - 1; i++) {
    bigrams.add(`${tokens[i]}_${tokens[i + 1]}`);
  }
  return bigrams;
}

function countTokenAndStemOverlap(sourceTokens: string[], queryTokens: Set<string>, queryList: string[]): number {
  let score = 0;
  const matched = new Set<string>();
  for (const t of sourceTokens) {
    if (queryTokens.has(t)) {
      if (!matched.has(t)) {
        matched.add(t);
        score += 1;
      }
      continue;
    }
    // Lightweight stem/prefix overlap for plurals & compound words (min length 4)
    if (t.length >= 4) {
      for (const q of queryList) {
        if (q.length >= 4 && (t.startsWith(q) || q.startsWith(t))) {
          if (!matched.has(t)) {
            matched.add(t);
            score += 0.65;
          }
          break;
        }
      }
    }
  }
  return score;
}

export function retrieveRelevantMemories(
  memories: SmartMemoryItem[],
  query: string,
  maxCount = 20
): SmartMemoryItem[] {
  if (!Array.isArray(memories) || memories.length === 0) return [];
  const queryTokenList = tokenizeForRelevance(query);
  const queryTokens = new Set(queryTokenList);
  const queryBigrams = extractTokenBigrams(queryTokenList);
  const isSelfProfileQuery = SELF_PROFILE_QUERY_RE.test(query);
  const isProjectQuery = PROJECT_INTENT_QUERY_RE.test(query);

  const scored = memories.map((m) => {
    let score = 0;
    if (m.pinned) score += 300;
    if (m.category === 'instruction' || m.category === 'style') score += 45;
    if (m.category === 'fact') score += isSelfProfileQuery ? 60 : 24;
    if (m.category === 'project') {
      score += isProjectQuery ? 56 : isSelfProfileQuery ? 48 : 20;
    }
    if (m.category === 'preference') {
      score += isSelfProfileQuery ? 48 : 18;
    }

    const memTokens = tokenizeForRelevance(m.content);
    const matches = countTokenAndStemOverlap(memTokens, queryTokens, queryTokenList);
    if (matches > 0) {
      score += 24 + matches * 16;
    }

    // Phrase-level bigram overlap bonus for multi-word entity/project queries
    if (queryBigrams.size > 0 && memTokens.length >= 2) {
      const memBigrams = extractTokenBigrams(memTokens);
      let bigramHits = 0;
      for (const bg of memBigrams) {
        if (queryBigrams.has(bg)) bigramHits++;
      }
      if (bigramHits > 0) {
        score += bigramHits * 22;
      }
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
 * including both the matched user request and paired assistant takeaway so Xenosh maintains
 * accurate continuity across ongoing projects without ever leaking locked/archived chats.
 */
export function retrieveRelevantPastChatContext(
  conversations: Conversation[],
  activeConversationId: string | null,
  query: string,
  maxSnippets = 3
): string[] {
  const queryTokenList = tokenizeForRelevance(query);
  const queryTokens = new Set(queryTokenList);
  const hasHighSignalSingle = queryTokenList.length === 1 && queryTokenList[0].length >= 5;
  if (queryTokens.size < 2 && !hasHighSignalSingle) return [];

  const queryBigrams = extractTokenBigrams(queryTokenList);
  const candidates: Array<{ score: number; snippet: string }> = [];

  for (const conv of conversations) {
    if (conv.id === activeConversationId || conv.locked || conv.archived) continue;
    if (!conv.messages || conv.messages.length === 0) continue;

    const titleTokens = tokenizeForRelevance(conv.title || '');
    const titleMatches = countTokenAndStemOverlap(titleTokens, queryTokens, queryTokenList);

    // Inspect recent messages (user + paired assistant takeaway) in that conversation
    const recentSlice = conv.messages.slice(-10);
    let bestMsgScore = 0;
    let bestUserText = '';
    let bestAssistantTakeaway = '';

    for (let i = 0; i < recentSlice.length; i++) {
      const m = recentSlice[i];
      if (m.role !== 'user' || !m.content || m.error) continue;
      const mTokens = tokenizeForRelevance(m.content);
      let overlap = countTokenAndStemOverlap(mTokens, queryTokens, queryTokenList);
      if (queryBigrams.size > 0 && mTokens.length >= 2) {
        const mBigrams = extractTokenBigrams(mTokens);
        for (const bg of mBigrams) {
          if (queryBigrams.has(bg)) overlap += 1.5;
        }
      }

      const nextMsg = recentSlice[i + 1];
      let assistantTakeaway = '';
      if (nextMsg && nextMsg.role === 'assistant' && nextMsg.content && !nextMsg.error) {
        const cleaned = nextMsg.content
          .replace(/\[(?:FOLLOWUPS|DAILY_ACTION|ACTION|PDF|PROMPT_BOX):[\s\S]*$/gi, '')
          .replace(/```[\s\S]*?```/g, '[code]')
          .replace(/[#*_`>]+/g, '')
          .replace(/\s+/g, ' ')
          .trim();
        const firstSentence = cleaned.split(/(?<=[.!?।])\s+/)[0] || cleaned;
        assistantTakeaway = firstSentence.slice(0, 110);
        // Also score assistant takeaway lightly in case key answer terms live there
        const aOverlap = countTokenAndStemOverlap(
          tokenizeForRelevance(cleaned.slice(0, 260)),
          queryTokens,
          queryTokenList
        );
        overlap += Math.min(2, aOverlap * 0.5);
      }

      if (overlap > bestMsgScore) {
        bestMsgScore = overlap;
        bestUserText = m.content.replace(/\s+/g, ' ').trim().slice(0, 120);
        bestAssistantTakeaway = assistantTakeaway;
      }
    }

    const totalScore = titleMatches * 2.2 + bestMsgScore;
    const threshold = hasHighSignalSingle ? 1.5 : 2;
    if (totalScore >= threshold && bestUserText) {
      const takeawayPart = bestAssistantTakeaway ? ` -> Outcome: ${bestAssistantTakeaway}` : '';
      candidates.push({
        score: totalScore,
        snippet: `Past chat "${conv.title.slice(0, 48)}": ${bestUserText}${takeawayPart}`.slice(0, 240),
      });
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  return candidates.slice(0, maxSnippets).map((c) => c.snippet);
}
