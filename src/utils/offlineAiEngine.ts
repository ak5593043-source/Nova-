import type { CharacterId } from '../types/character.ts';

export interface OfflineEngineSpec {
  id: string;
  name: string;
  shortName: string;
  sizeLabel: string;
  tag: string;
  languages: string;
  description: string;
  cacheMatchToken: string;
  dtype: 'q4';
  rank: number; // Lower = higher quality priority when auto-selecting a downloaded engine
}

/**
 * 3 Verified Free, Public, Ungated HuggingFace ONNX Offline AI Engines
 * All run 100% locally in-browser / Android WebView (WebGPU with automatic WASM fallback)
 * and cache permanently on-device for zero-internet chat & Q&A.
 */
export const OFFLINE_ENGINE_CATALOG: readonly OfflineEngineSpec[] = [
  {
    id: 'onnx-community/Qwen2.5-1.5B-Instruct',
    name: 'Qwen 2.5 · 1.5B Pro',
    shortName: 'Qwen 2.5 1.5B',
    sizeLabel: '~950 MB',
    tag: 'Best Overall',
    languages: 'Hindi · Hinglish · English',
    description:
      'Best free offline brain for natural Hindi/Hinglish chat, accurate Q&A, coding, and study explanations.',
    cacheMatchToken: 'Qwen2.5-1.5B-Instruct',
    dtype: 'q4',
    rank: 1,
  },
  {
    id: 'HuggingFaceTB/SmolLM2-1.7B-Instruct',
    name: 'SmolLM2 · 1.7B Genius',
    shortName: 'SmolLM2 1.7B',
    sizeLabel: '~1.0 GB',
    tag: 'Deep Q&A',
    languages: 'English · Hinglish · Study',
    description:
      '1.7B Apache-2.0 open-source model trained for deep factual Q&A, reasoning, writing, and study help.',
    cacheMatchToken: 'SmolLM2-1.7B-Instruct',
    dtype: 'q4',
    rank: 2,
  },
  {
    id: 'onnx-community/Qwen2.5-0.5B-Instruct',
    name: 'Qwen 2.5 · 0.5B Fast',
    shortName: 'Qwen 2.5 0.5B',
    sizeLabel: '~380 MB',
    tag: 'Fast & Light',
    languages: 'Hindi · Hinglish · English',
    description:
      'Lightweight, ultra-fast engine ideal for phones with limited storage or RAM — snappy daily chat.',
    cacheMatchToken: 'Qwen2.5-0.5B-Instruct',
    dtype: 'q4',
    rank: 3,
  },
] as const;

export const DEFAULT_OFFLINE_MODEL_ID = OFFLINE_ENGINE_CATALOG[0].id;

// Backward-compatible exports for existing references
export const OFFLINE_MODEL_ID = DEFAULT_OFFLINE_MODEL_ID;
export const OFFLINE_MODEL_DISPLAY_NAME = OFFLINE_ENGINE_CATALOG[0].name;
export const OFFLINE_MODEL_SIZE_LABEL = OFFLINE_ENGINE_CATALOG[0].sizeLabel;

const OFFLINE_SELECTED_MODEL_KEY = 'nova_offline_selected_model_v2';
const OFFLINE_CACHED_MAP_KEY = 'nova_offline_cached_models_v2';
const LEGACY_QWEN05_CACHED_FLAG_KEY = 'nova_offline_qwen25_cached_v1';

export function getOfflineEngineSpec(modelId?: string | null): OfflineEngineSpec {
  return (
    OFFLINE_ENGINE_CATALOG.find((m) => m.id === modelId) || OFFLINE_ENGINE_CATALOG[0]
  );
}

export type OfflineModelStatus =
  | 'not-downloaded'
  | 'cached'
  | 'downloading'
  | 'loading'
  | 'ready'
  | 'error';

export interface OfflineSingleModelState {
  status: OfflineModelStatus;
  progress: number; // 0..100
  file: string;
  device: 'webgpu' | 'wasm' | null;
  error: string | null;
}

export interface OfflineModelState extends OfflineSingleModelState {
  selectedModelId: string;
  activeModelName: string;
  activeModelShortName: string;
  models: Record<string, OfflineSingleModelState>;
}

export interface OfflineReplyRequest {
  messages: Array<{ role: 'user' | 'assistant' | 'system'; content: string }>;
  characterId: CharacterId;
  addressUserAs?: 'name' | 'sir';
  emotionalMode?: boolean;
  language?: 'auto' | 'en' | 'hi' | 'hinglish';
  memories?: string[];
  onToken?: (delta: string) => void;
  signal?: AbortSignal;
}

export interface OfflineReplyResult {
  text: string;
  engine: 'on-device-llm' | 'instant-offline';
  modelLabel: string;
}

// ============================================================================
// SAFE ARITHMETIC & UNIT CALCULATOR (ZERO eval())
// ============================================================================

export function tryEvaluateOfflineMath(raw: string): string | null {
  const text = (raw || '').trim();
  if (!text) return null;

  // Percentage: "15% of 2400" or "2400 ka 15%"
  const pctEn = text.match(/(\d+(?:\.\d+)?)\s*%\s*(?:of)\s*(\d+(?:\.\d+)?)/i);
  if (pctEn) {
    const pct = Number(pctEn[1]);
    const total = Number(pctEn[2]);
    if (Number.isFinite(pct) && Number.isFinite(total)) {
      const val = (pct / 100) * total;
      return `**${pct}% of ${total} = ${Number(val.toFixed(6))}**`;
    }
  }
  const pctHi = text.match(
    /(\d+(?:\.\d+)?)\s*(?:ka|ke|ki)\s*(\d+(?:\.\d+)?)\s*(?:%|percent|pratishat)/i
  );
  if (pctHi) {
    const total = Number(pctHi[1]);
    const pct = Number(pctHi[2]);
    if (Number.isFinite(pct) && Number.isFinite(total)) {
      const val = (pct / 100) * total;
      return `**${total} ka ${pct}% = ${Number(val.toFixed(6))}**`;
    }
  }

  // Unit conversions: km <-> miles, c <-> f, kg <-> lb
  const convMatch = text.match(
    /(-?\d+(?:\.\d+)?)\s*(km|kilometers?|miles?|mi|kg|kilograms?|lbs?|pounds?|c|celsius|f|fahrenheit)\s*(?:to|in|into|me|mein)\s*(km|kilometers?|miles?|mi|kg|kilograms?|lbs?|pounds?|c|celsius|f|fahrenheit)/i
  );
  if (convMatch) {
    const num = Number(convMatch[1]);
    const from = convMatch[2].toLowerCase();
    const to = convMatch[3].toLowerCase();
    if (Number.isFinite(num)) {
      if (from.startsWith('km') && to.startsWith('mi')) {
        return `**${num} km = ${(num * 0.621371).toFixed(3)} miles**`;
      }
      if (from.startsWith('mi') && to.startsWith('km')) {
        return `**${num} miles = ${(num * 1.60934).toFixed(3)} km**`;
      }
      if (from.startsWith('kg') && (to.startsWith('lb') || to.startsWith('pound'))) {
        return `**${num} kg = ${(num * 2.20462).toFixed(3)} lbs**`;
      }
      if ((from.startsWith('lb') || from.startsWith('pound')) && to.startsWith('kg')) {
        return `**${num} lbs = ${(num * 0.453592).toFixed(3)} kg**`;
      }
      if ((from === 'c' || from.startsWith('cel')) && (to === 'f' || to.startsWith('fah'))) {
        return `**${num}°C = ${((num * 9) / 5 + 32).toFixed(2)}°F**`;
      }
      if ((from === 'f' || from.startsWith('fah')) && (to === 'c' || to.startsWith('cel'))) {
        return `**${num}°F = ${(((num - 32) * 5) / 9).toFixed(2)}°C**`;
      }
    }
  }

  // Square root: "sqrt(144)" or "square root of 144"
  const sqrtMatch = text.match(/(?:sqrt\s*\(|square\s*root\s*(?:of)?\s*)(\d+(?:\.\d+)?)\)?/i);
  if (sqrtMatch) {
    const n = Number(sqrtMatch[1]);
    if (Number.isFinite(n) && n >= 0) {
      const r = Math.sqrt(n);
      return `**√${n} = ${Number(r.toFixed(6))}**`;
    }
  }

  // Extract pure arithmetic expression like "25 * 48 + 10" or "calculate (12+8)/4"
  const cleaned = text
    .replace(/^(?:calculate|compute|solve|what\s+is|eval|kitna\s+hoga|batao)\s*/i, '')
    .replace(/[=?]+$/g, '')
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .trim();

  if (!/^[0-9+\-*/().^\s]{3,80}$/.test(cleaned) || !/[+\-*/^]/.test(cleaned)) {
    return null;
  }

  const val = parseArithmeticExpression(cleaned);
  if (val === null || !Number.isFinite(val)) return null;
  const formatted = Number.isInteger(val) ? String(val) : String(Number(val.toFixed(6)));
  return `**${cleaned} = ${formatted}**`;
}

// Recursive descent parser supporting +, -, *, /, ^, parentheses, unary minus
function parseArithmeticExpression(expr: string): number | null {
  let pos = 0;
  const s = expr.replace(/\s+/g, '');

  const parseExpr = (): number => {
    let left = parseTerm();
    while (pos < s.length && (s[pos] === '+' || s[pos] === '-')) {
      const op = s[pos++];
      const right = parseTerm();
      left = op === '+' ? left + right : left - right;
    }
    return left;
  };

  const parseTerm = (): number => {
    let left = parsePower();
    while (pos < s.length && (s[pos] === '*' || s[pos] === '/')) {
      const op = s[pos++];
      const right = parsePower();
      if (op === '/' && right === 0) throw new Error('div0');
      left = op === '*' ? left * right : left / right;
    }
    return left;
  };

  const parsePower = (): number => {
    let base = parseUnary();
    if (pos < s.length && s[pos] === '^') {
      pos++;
      const exp = parsePower();
      base = Math.pow(base, exp);
    }
    return base;
  };

  const parseUnary = (): number => {
    if (s[pos] === '+') {
      pos++;
      return parseUnary();
    }
    if (s[pos] === '-') {
      pos++;
      return -parseUnary();
    }
    return parsePrimary();
  };

  const parsePrimary = (): number => {
    if (s[pos] === '(') {
      pos++;
      const v = parseExpr();
      if (s[pos] !== ')') throw new Error('paren');
      pos++;
      return v;
    }
    const start = pos;
    while (pos < s.length && /[0-9.]/.test(s[pos])) pos++;
    if (start === pos) throw new Error('num');
    const n = Number(s.slice(start, pos));
    if (!Number.isFinite(n)) throw new Error('nan');
    return n;
  };

  try {
    const result = parseExpr();
    if (pos !== s.length) return null;
    return result;
  } catch {
    return null;
  }
}

// ============================================================================
// INSTANT SMART OFFLINE COMPANION ENGINE (Works immediately with 0 downloads)
// ============================================================================

function detectPreferredReplyLang(text: string, settingLang?: string): 'hi' | 'hinglish' | 'en' {
  if (settingLang === 'hi') return 'hi';
  if (settingLang === 'en') return 'en';
  if (settingLang === 'hinglish') return 'hinglish';
  if (/[\u0900-\u097F]/.test(text)) return 'hi';
  if (
    /\b(kya|kaise|kaisa|kaisi|hai|hain|hoon|hu|tum|aap|main|mera|meri|mere|karo|batao|bolo|yaar|bhai|dost|aaj|kal|abhi|theek|thik|udas|khush|bahut|thoda|samajh|madad|naam|samay|time|din|shukriya|dhanyawad|namaste|suno)\b/i.test(
      text
    )
  ) {
    return 'hinglish';
  }
  return 'en';
}

export function generateSmartOfflineFallback(params: {
  userText: string;
  characterId: CharacterId;
  addressUserAs?: 'name' | 'sir';
  language?: 'auto' | 'en' | 'hi' | 'hinglish';
  memories?: string[];
  modelDownloaded?: boolean;
}): string {
  const {
    userText,
    characterId,
    addressUserAs = 'name',
    language,
    memories = [],
    modelDownloaded = false,
  } = params;
  const clean = (userText || '').trim();
  const lower = clean.toLowerCase();
  const isFemale = characterId === 'jarvis-female';
  const callName = addressUserAs === 'sir' ? 'Sir' : 'Jagjit';
  const lang = detectPreferredReplyLang(clean, language);
  const selfName = isFemale ? 'NOVA' : 'Jarvis';

  // 1. Live Arithmetic / Percentage / Unit Conversion
  const mathResult = tryEvaluateOfflineMath(clean);
  if (mathResult) {
    return lang === 'en'
      ? `Here you go, ${callName}: ${mathResult}`
      : `${callName}, iska answer yeh raha: ${mathResult}`;
  }

  // 2. Live Date / Time / Day
  if (
    /\b(what time|current time|time kya|kitne baje|samay kya|aaj kya din|today'?s date|aaj ki tarikh|tarikh kya|date today|what day is)\b|समय|तारीख|कितने बजे/i.test(
      clean
    )
  ) {
    const now = new Date();
    const timeStr = now.toLocaleTimeString('en-IN', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });
    const dateStr = now.toLocaleDateString('en-IN', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
    if (lang === 'en') {
      return `Right now it is **${timeStr}** on **${dateStr}**, ${callName}.`;
    }
    return `${callName}, abhi **${timeStr}** baj rahe hain aur aaj **${dateStr}** hai.`;
  }

  // 3. Address preference confirmation ("mujhe sir bolo" / "sir mat bolo")
  if (/\b(mujhe sir bol|call me sir|sir bola karo|sir bolna|aage se sir|next time se sir)\b/i.test(lower)) {
    return isFemale
      ? `Bilkul Sir! Ab se main aapko hamesha Sir hi bolungi. Bataiye, kya baat karni hai?`
      : `Bilkul Sir! Ab se main aapko hamesha Sir hi bolunga. Bataiye, kya help karoon?`;
  }
  if (/\b(sir mat bolo|dont call me sir|don't call me sir|call me jagjit|mujhe jagjit bolo)\b/i.test(lower)) {
    return isFemale
      ? `Done Jagjit! Ab se seedha Jagjit hi bolungi — bilkul apne dost ki tarah.`
      : `Done Jagjit! Ab se seedha Jagjit hi bolunga — bilkul apni dosti wali vibe mein.`;
  }

  // 4. Smart Memory recall
  if (
    /\b(what do you remember|mere bare mein|mera naam|my name|yaad hai|remember about me|memories)\b/i.test(
      lower
    )
  ) {
    if (memories.length > 0) {
      const top = memories
        .slice(0, 6)
        .map((m) => `- ${m.replace(/^\[[^\]]+\]\s*/, '')}`)
        .join('\n');
      return lang === 'en'
        ? `Of course I remember you, ${callName}! Here is what I have saved locally:\n${top}`
        : `Haan ${callName}, mujhe yaad hai! Mere paas tumhare bare mein yeh baatein saved hain:\n${top}`;
    }
    return lang === 'en'
      ? `You're ${callName}, and I'm ${selfName} — your personal companion. Tell me anything you want me to remember and I'll keep it saved locally even offline.`
      : `${callName}, tumhara naam mujhe ache se yaad hai! Agar kuch aur yaad rakhwana ho toh bata do, offline mein bhi safe rahega.`;
  }

  // 5. Greetings & How are you
  if (
    /^(hi|hello|hey|hii+|namaste|namaskar|assalam|good morning|good evening|good night|kaise ho|kaisi ho|kya haal|how are you|sup|yo)\b/i.test(
      lower
    )
  ) {
    if (/good night|shubah ratri|so jao|sone ja/i.test(lower)) {
      return isFemale
        ? `Good night ${callName}! Aaram se so jao, kal fresh mind ke saath milte hain.`
        : `Good night ${callName}! Badhiya neend lo, kal milte hain.`;
    }
    if (/good morning|suprabhat/i.test(lower)) {
      return isFemale
        ? `Good morning ${callName}! Aaj ka din shandaar jaaye — bolo, aaj kya plan hai?`
        : `Good morning ${callName}! Naya din, nayi energy — bata aaj kya scene hai?`;
    }
    if (lang === 'en') {
      return isFemale
        ? `Hey ${callName}! I'm ${selfName}, right here with you — even offline. What's on your mind today?`
        : `Hey ${callName}! ${selfName} here and ready, even offline. What are we working on today?`;
    }
    return isFemale
      ? `Hey ${callName}! Main ${selfName} hoon, bilkul theek hoon aur offline mein bhi tumhare saath hoon. Bolo, aaj dil kaisa hai aur kya baat karni hai?`
      : `Hey ${callName}! Main ${selfName} hoon, ekdum mast! Offline hoon tab bhi yahin hoon. Bata, aaj kya scene hai?`;
  }

  // 6. Emotional support
  if (
    /\b(sad|udas|udaas|depressed|lonely|akela|akeli|stressed|tension|pareshan|thak gaya|tired|cry|rona|heartbreak|mood off|bura lag|dukhi|anxious|worried)\b/i.test(
      lower
    )
  ) {
    if (lang === 'en') {
      return isFemale
        ? `Hey ${callName}, I can feel that things feel heavy right now. You don't have to carry it all alone — take a slow breath and tell me what happened. I'm listening without judging.`
        : `Hey ${callName}, sounds like it's been a rough stretch. Take a minute, let it out — tell me what's bothering you and we'll figure it out step by step together.`;
    }
    return isFemale
      ? `${callName}, main samajh sakti hoon ki abhi mann thoda bhari lag raha hai... tumhe akela feel karne ki zaroorat nahi hai. Aaram se khul ke batao kya hua, main poori baat dil se sun rahi hoon.`
      : `${callName}, tension mat lo yaar — kabhi kabhi din heavy ho jaata hai. Khul ke batao kya baat pareshan kar rahi hai, milkar iska hal nikaalte hain.`;
  }

  // 7. Happy / Good news / Thanks / Compliments
  if (
    /\b(thank you|thanks|shukriya|dhanyawad|love you|best friend|awesome|great|mast|badhiya|khush|happy|excited|jeeta|selected|passed)\b/i.test(
      lower
    )
  ) {
    if (lang === 'en') {
      return isFemale
        ? `That genuinely makes me smile, ${callName}! Always here for you — tell me more!`
        : `Awesome to hear that, ${callName}! Always got your back — what's next?`;
    }
    return isFemale
      ? `Aww ${callName}, yeh sun ke sach mein bahut accha laga! Hamesha tumhare saath hoon — batao aage kya karna hai?`
      : `Bahut badhiya ${callName}! Dil khush kar diya yaar — aise hi aage badhte raho!`;
  }

  // 8. Identity / Who are you
  if (
    /\b(who are you|tum kaun ho|aap kaun|your name|tumhara naam|what can you do|kya kar sakte|kya kar sakti)\b/i.test(
      lower
    )
  ) {
    return lang === 'en'
      ? `I'm **${selfName}**, your personal AI companion, ${callName}. Even in Offline Mode, I can chat with you, solve math & unit conversions, help with coding/study topics, remember your preferences, and speak out loud via offline TTS.`
      : `Main **${selfName}** hoon, ${callName} — ${isFemale ? 'tumhari apni' : 'tumhara apna'} AI dost! Offline mode mein bhi main baat kar ${isFemale ? 'sakti' : 'sakta'} hoon, math/calculations solve kar ${isFemale ? 'sakti' : 'sakta'} hoon, coding/study mein help aur offline voice (TTS) se bol ${isFemale ? 'sakti' : 'sakta'} hoon.`;
  }

  // 9. Practical Knowledge & Coding Quick-Answers
  if (
    /\b(python|javascript|typescript|react|html|css|sql|git|loop|function|array|api|dsa|algorithm)\b/i.test(
      lower
    )
  ) {
    if (/\bpython\b/i.test(lower)) {
      return `${callName}, Python mein quick reference:\n\`\`\`python\n# Function + List Comprehension\ndef greet(name: str) -> str:\n    return f"Hello, {name}!"\n\nsquares = [x * x for x in range(1, 6)]\nprint(greet("${callName}"), squares)\n\`\`\`\nSettings → Offline AI se **Qwen 2.5 · 1.5B Pro** ya **SmolLM2 · 1.7B** download kar lo taaki har coding & Q&A sawal 100% offline deep level par solve ho sake!`;
    }
    if (/\breact\b/i.test(lower)) {
      return `${callName}, React ka clean state + effect pattern:\n\`\`\`tsx\nimport { useState, useEffect } from 'react';\n\nexport function Counter() {\n  const [count, setCount] = useState(0);\n  useEffect(() => {\n    document.title = \`Count: \${count}\`;\n  }, [count]);\n  return <button onClick={() => setCount(c => c + 1)}>Count: {count}</button>;\n}\n\`\`\`\nKisi specific hook ya bug ke baare mein puchna ho toh batao!`;
    }
    if (/\bgit\b/i.test(lower)) {
      return `${callName}, essential Git commands:\n- \`git status\` — changed files dekho\n- \`git add .\` — changes stage karo\n- \`git commit -m "message"\` — commit save karo\n- \`git push origin main\` — GitHub par push karo\n- \`git pull --rebase\` — latest changes lao`;
    }
  }

  // 10. Study / Productivity / Motivation / Routine planning
  if (
    /\b(study|padhai|exam|plan|schedule|routine|focus|motivation|motivate|procrastinat|productivity|timetable)\b/i.test(
      lower
    )
  ) {
    return lang === 'en'
      ? `Here is a focused 3-step plan for you, ${callName}:\n1. **Pick 1 top priority** — ignore everything else for the next 25 minutes (Pomodoro).\n2. **Phone away & active recall** — write key points from memory instead of just rereading.\n3. **5-minute reset** — stretch, step away, then start the next 25-minute block.\n\nTell me the exact subject or goal and I'll break it down with you!`
      : `${callName}, ek solid aur simple focus plan follow karo:\n1. **Sirf 1 sabse zaroori topic chuno** — agle 25 minute sirf usi par focus karo.\n2. **Active practice karo** — sirf padhne ke bajaye main points khud likho ya bol kar revise karo.\n3. **5 minute break lo**, phir agla 25-minute slot shuru karo.\n\nApna exact subject ya goal batao, milkar usko easy bana dete hain!`;
  }

  // 11. Natural conversational fallback + gentle guidance to download one of the 3 free offline AI engines
  const modelTipEn = modelDownloaded
    ? ''
    : `\n\n*(Tip: Download a free offline engine like **Qwen 2.5 · 1.5B Pro** or **SmolLM2 · 1.7B** once in Settings → Offline AI for full ChatGPT-level offline answers anytime without internet.)*`;
  const modelTipHi = modelDownloaded
    ? ''
    : `\n\n*(Tip: Ek baar Settings → Offline AI se free **Qwen 2.5 · 1.5B Pro** ya **SmolLM2 · 1.7B** engine download kar lo, phir bina internet ke bhi har sawal ka ekdum smart, full AI jawab milega!)*`;

  if (lang === 'en') {
    return `${callName}, I heard you clearly ("${clean.slice(0, 90)}${clean.length > 90 ? '...' : ''}"). Right now I'm running in lightweight Instant Offline mode, so I can immediately help with math, conversions, time, saved memory, study plans, and casual conversation.${modelTipEn}`;
  }

  return `${callName}, maine tumhari baat sun li! Abhi main Instant Offline mode mein hoon — isme main math, date/time, saved memories, study plans aur friendly baat-cheet turant kar ${isFemale ? 'sakti' : 'sakta'} hoon. Thoda detail mein batao tum kis cheez mein help chahte ho?${modelTipHi}`;
}

// ============================================================================
// MULTI-ENGINE ON-DEVICE NEURAL LLM WORKER MANAGER
// Supports Qwen 2.5 1.5B Pro, SmolLM2 1.7B Genius, and Qwen 2.5 0.5B Fast
// ============================================================================

function createEmptySingleState(): OfflineSingleModelState {
  return {
    status: 'not-downloaded',
    progress: 0,
    file: '',
    device: null,
    error: null,
  };
}

class OfflineAiController {
  private worker: Worker | null = null;
  private selectedModelId: string = DEFAULT_OFFLINE_MODEL_ID;
  private models: Record<string, OfflineSingleModelState> = {};
  private listeners = new Set<(state: OfflineModelState) => void>();
  private loadResolvers = new Map<
    string,
    Array<{ resolve: () => void; reject: (err: Error) => void }>
  >();
  private activeGen: {
    requestId: string;
    onToken?: (delta: string) => void;
    resolve: (text: string) => void;
    reject: (err: Error) => void;
  } | null = null;
  private idleUnloadTimer: ReturnType<typeof setTimeout> | null = null;
  private lastProgressNotifyTs = 0;
  private readonly IDLE_UNLOAD_MS = 3 * 60 * 1000;

  constructor() {
    for (const spec of OFFLINE_ENGINE_CATALOG) {
      this.models[spec.id] = createEmptySingleState();
    }

    if (typeof window !== 'undefined') {
      try {
        const savedSelected = window.localStorage.getItem(OFFLINE_SELECTED_MODEL_KEY);
        if (savedSelected && OFFLINE_ENGINE_CATALOG.some((m) => m.id === savedSelected)) {
          this.selectedModelId = savedSelected;
        }

        const cachedRaw = window.localStorage.getItem(OFFLINE_CACHED_MAP_KEY);
        if (cachedRaw) {
          const parsed = JSON.parse(cachedRaw) as Record<string, boolean>;
          for (const spec of OFFLINE_ENGINE_CATALOG) {
            if (parsed?.[spec.id]) {
              this.models[spec.id] = {
                ...this.models[spec.id],
                status: 'cached',
                progress: 100,
              };
            }
          }
        }

        // Migrate legacy v1 Qwen 0.5B flag if present
        if (window.localStorage.getItem(LEGACY_QWEN05_CACHED_FLAG_KEY) === '1') {
          const qwen05 = 'onnx-community/Qwen2.5-0.5B-Instruct';
          if (this.models[qwen05] && this.models[qwen05].status === 'not-downloaded') {
            this.models[qwen05] = { ...this.models[qwen05], status: 'cached', progress: 100 };
          }
        }
      } catch {
        // ignore storage restrictions
      }
      void this.syncCachedStatusFromBrowserCache();
    }
  }

  private persistCachedFlags() {
    if (typeof window === 'undefined') return;
    try {
      const map: Record<string, boolean> = {};
      for (const spec of OFFLINE_ENGINE_CATALOG) {
        const st = this.models[spec.id]?.status;
        if (st === 'cached' || st === 'ready') {
          map[spec.id] = true;
        }
      }
      window.localStorage.setItem(OFFLINE_CACHED_MAP_KEY, JSON.stringify(map));
    } catch {
      // ignore
    }
  }

  public getState(): OfflineModelState {
    const activeSpec = getOfflineEngineSpec(this.selectedModelId);
    const activeSingle = this.models[activeSpec.id] || createEmptySingleState();

    // If selected engine isn't downloaded yet, check if another engine is already ready/cached so badges reflect readiness
    let summarySingle = activeSingle;
    let summarySpec = activeSpec;
    if (activeSingle.status === 'not-downloaded') {
      const bestAvailable = this.getBestDownloadedSpec();
      if (bestAvailable) {
        summarySpec = bestAvailable;
        summarySingle = this.models[bestAvailable.id] || activeSingle;
      }
    }

    const modelsClone: Record<string, OfflineSingleModelState> = {};
    for (const spec of OFFLINE_ENGINE_CATALOG) {
      modelsClone[spec.id] = { ...(this.models[spec.id] || createEmptySingleState()) };
    }

    return {
      ...summarySingle,
      selectedModelId: this.selectedModelId,
      activeModelName: summarySpec.name,
      activeModelShortName: summarySpec.shortName,
      models: modelsClone,
    };
  }

  private getBestDownloadedSpec(): OfflineEngineSpec | null {
    const ordered = [...OFFLINE_ENGINE_CATALOG].sort((a, b) => a.rank - b.rank);
    // Prefer ready first, then cached
    for (const spec of ordered) {
      if (this.models[spec.id]?.status === 'ready') return spec;
    }
    for (const spec of ordered) {
      if (this.models[spec.id]?.status === 'cached') return spec;
    }
    return null;
  }

  public subscribe(listener: (state: OfflineModelState) => void): () => void {
    this.listeners.add(listener);
    listener(this.getState());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify() {
    const snapshot = this.getState();
    this.listeners.forEach((fn) => fn(snapshot));
  }

  private updateModelState(modelId: string, patch: Partial<OfflineSingleModelState>) {
    const cur = this.models[modelId] || createEmptySingleState();
    this.models[modelId] = { ...cur, ...patch };
    this.notify();
  }

  public selectModel(modelId: string) {
    const spec = getOfflineEngineSpec(modelId);
    this.selectedModelId = spec.id;
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(OFFLINE_SELECTED_MODEL_KEY, spec.id);
      } catch {
        // ignore
      }
    }
    this.notify();
  }

  public async syncCachedStatusFromBrowserCache(): Promise<boolean> {
    if (typeof caches === 'undefined') {
      return Boolean(this.getBestDownloadedSpec());
    }
    let anyCached = false;
    try {
      const cacheNames = await caches.keys();
      const tfCaches = cacheNames.filter((n) => n.toLowerCase().includes('transformers'));
      const allUrls: string[] = [];
      for (const name of tfCaches) {
        const cache = await caches.open(name);
        const keys = await cache.keys();
        for (const req of keys) {
          allUrls.push(req.url);
        }
      }

      let changed = false;
      for (const spec of OFFLINE_ENGINE_CATALOG) {
        const hasModel = allUrls.some(
          (url) => url.includes(spec.cacheMatchToken) && url.includes('.onnx')
        );
        const cur = this.models[spec.id] || createEmptySingleState();
        if (hasModel) {
          anyCached = true;
          if (cur.status === 'not-downloaded') {
            this.models[spec.id] = { ...cur, status: 'cached', progress: 100, error: null };
            changed = true;
          }
        }
      }

      if (changed) {
        this.persistCachedFlags();
        this.notify();
      }
    } catch {
      // ignore Cache API errors in restricted contexts
    }
    return anyCached || Boolean(this.getBestDownloadedSpec());
  }

  private ensureWorker(): Worker {
    if (this.worker) return this.worker;
    if (typeof Worker === 'undefined') {
      throw new Error('Web Workers are not supported on this device.');
    }

    const worker = new Worker(new URL('../workers/offlineLlm.worker.ts', import.meta.url), {
      type: 'module',
    });

    worker.onmessage = (event: MessageEvent<any>) => {
      const data = event.data;
      if (!data || typeof data !== 'object') return;
      const modelId: string =
        typeof data.modelId === 'string' && data.modelId ? data.modelId : this.selectedModelId;

      if (data.type === 'progress') {
        const cur = this.models[modelId] || createEmptySingleState();
        const rawProgress = typeof data.progress === 'number' ? data.progress : cur.progress;
        const pct = Math.max(0, Math.min(100, Math.round(rawProgress)));
        const nextStatus: OfflineModelStatus =
          data.status === 'initiate' || data.status === 'download' || data.status === 'progress'
            ? cur.status === 'cached'
              ? 'loading'
              : 'downloading'
            : 'loading';
        const nextFile =
          typeof data.file === 'string' ? data.file.split('/').pop() || data.file : '';

        // Secondary main-thread throttle to ensure mobile touch/scroll stays 60fps
        const now = Date.now();
        const unchanged =
          cur.status === nextStatus && cur.progress === pct && cur.file === nextFile;
        if (unchanged) return;
        if (pct < 100 && cur.status === nextStatus && now - this.lastProgressNotifyTs < 220) {
          this.models[modelId] = {
            ...cur,
            status: nextStatus,
            progress: pct,
            file: nextFile,
            error: null,
          };
          return;
        }
        this.lastProgressNotifyTs = now;
        this.updateModelState(modelId, {
          status: nextStatus,
          progress: pct,
          file: nextFile,
          error: null,
        });
        return;
      }

      if (data.type === 'cached') {
        // Model files were downloaded cleanly to Browser Cache API & worker RAM was freed immediately
        this.models[modelId] = {
          status: 'cached',
          progress: 100,
          file: '',
          device: data.device === 'webgpu' ? 'webgpu' : 'wasm',
          error: null,
        };
        this.persistCachedFlags();
        this.notify();

        const pending = this.loadResolvers.get(modelId) || [];
        this.loadResolvers.delete(modelId);
        pending.forEach((p) => p.resolve());

        // Terminate idle worker right away so Android OS reclaims 100% of WASM download heap
        this.terminateIdleWorkerIfSafe();
        return;
      }

      if (data.type === 'unloaded') {
        for (const spec of OFFLINE_ENGINE_CATALOG) {
          if (this.models[spec.id]?.status === 'ready') {
            this.models[spec.id] = {
              ...this.models[spec.id],
              status: 'cached',
              progress: 100,
            };
          }
        }
        this.notify();
        this.terminateIdleWorkerIfSafe();
        return;
      }

      if (data.type === 'ready') {
        // Any previously 'ready' model in RAM was replaced by this newly loaded model, so demote others to 'cached'
        for (const spec of OFFLINE_ENGINE_CATALOG) {
          if (spec.id !== modelId && this.models[spec.id]?.status === 'ready') {
            this.models[spec.id] = {
              ...this.models[spec.id],
              status: 'cached',
              progress: 100,
            };
          }
        }
        this.models[modelId] = {
          status: 'ready',
          progress: 100,
          file: '',
          device: data.device === 'webgpu' ? 'webgpu' : 'wasm',
          error: null,
        };
        this.persistCachedFlags();
        this.notify();
        this.scheduleIdleUnload();

        const pending = this.loadResolvers.get(modelId) || [];
        this.loadResolvers.delete(modelId);
        pending.forEach((p) => p.resolve());
        return;
      }

      if (data.type === 'load_error') {
        const errMsg = String(data.error || 'Could not load offline AI model.');
        this.updateModelState(modelId, { status: 'error', error: errMsg });
        const pending = this.loadResolvers.get(modelId) || [];
        this.loadResolvers.delete(modelId);
        pending.forEach((p) => p.reject(new Error(errMsg)));
        return;
      }

      if (data.type === 'token' && this.activeGen && data.requestId === this.activeGen.requestId) {
        if (typeof data.token === 'string' && data.token) {
          this.activeGen.onToken?.(data.token);
        }
        return;
      }

      if (data.type === 'done' && this.activeGen && data.requestId === this.activeGen.requestId) {
        const gen = this.activeGen;
        this.activeGen = null;
        this.scheduleIdleUnload();
        gen.resolve(typeof data.text === 'string' ? data.text : '');
        return;
      }

      if (
        data.type === 'generate_error' &&
        this.activeGen &&
        data.requestId === this.activeGen.requestId
      ) {
        const gen = this.activeGen;
        this.activeGen = null;
        gen.reject(new Error(String(data.error || 'Offline generation failed')));
        return;
      }

      if (data.type === 'cache_cleared') {
        if (data.modelId && this.models[data.modelId]) {
          this.models[data.modelId] = createEmptySingleState();
        } else {
          for (const spec of OFFLINE_ENGINE_CATALOG) {
            this.models[spec.id] = createEmptySingleState();
          }
        }
        this.persistCachedFlags();
        this.notify();
        this.terminateIdleWorkerIfSafe();
      }
    };

    worker.onerror = (err) => {
      const message = err?.message || 'Offline AI worker crashed.';
      for (const [mId, resolvers] of this.loadResolvers.entries()) {
        this.models[mId] = { ...(this.models[mId] || createEmptySingleState()), status: 'error', error: message };
        resolvers.forEach((p) => p.reject(new Error(message)));
      }
      this.loadResolvers.clear();
      this.notify();

      if (this.activeGen) {
        const gen = this.activeGen;
        this.activeGen = null;
        gen.reject(new Error(message));
      }

      // Reset dead worker so next attempt spawns a fresh one
      try {
        worker.terminate();
      } catch {
        // ignore
      }
      if (this.worker === worker) {
        this.worker = null;
      }
    };

    this.worker = worker;
    return worker;
  }

  private isAnyEngineBusy(): boolean {
    return OFFLINE_ENGINE_CATALOG.some((spec) => {
      const st = this.models[spec.id]?.status;
      return st === 'downloading' || st === 'loading';
    });
  }

  private clearIdleUnloadTimer() {
    if (this.idleUnloadTimer) {
      clearTimeout(this.idleUnloadTimer);
      this.idleUnloadTimer = null;
    }
  }

  private scheduleIdleUnload() {
    this.clearIdleUnloadTimer();
    if (typeof setTimeout === 'undefined') return;
    this.idleUnloadTimer = setTimeout(() => {
      if (!this.activeGen && !this.isAnyEngineBusy()) {
        this.unloadFromMemory();
      }
    }, this.IDLE_UNLOAD_MS);
  }

  private terminateIdleWorkerIfSafe() {
    if (!this.worker) return;
    if (this.activeGen || this.isAnyEngineBusy() || this.loadResolvers.size > 0) return;
    const anyReady = OFFLINE_ENGINE_CATALOG.some((s) => this.models[s.id]?.status === 'ready');
    if (anyReady) return;
    try {
      this.worker.terminate();
    } catch {
      // ignore
    }
    this.worker = null;
  }

  /**
   * Releases any in-RAM neural model and terminates the worker thread so mobile devices
   * keep 100% free RAM while online or idle (cached files remain safely on disk).
   */
  public unloadFromMemory(): void {
    this.clearIdleUnloadTimer();
    if (this.activeGen || this.isAnyEngineBusy()) return;

    let changed = false;
    for (const spec of OFFLINE_ENGINE_CATALOG) {
      if (this.models[spec.id]?.status === 'ready') {
        this.models[spec.id] = {
          ...this.models[spec.id],
          status: 'cached',
          progress: 100,
        };
        changed = true;
      }
    }

    if (this.worker) {
      try {
        this.worker.terminate();
      } catch {
        // ignore
      }
      this.worker = null;
    }

    if (changed) {
      this.notify();
    }
  }

  public async downloadOrLoadModel(
    modelId?: string,
    options?: { keepInRam?: boolean }
  ): Promise<void> {
    const spec = getOfflineEngineSpec(modelId || this.selectedModelId);
    this.selectModel(spec.id);

    const cur = this.models[spec.id] || createEmptySingleState();
    const keepInRam = options?.keepInRam ?? true;

    if (cur.status === 'ready') return;
    if (cur.status === 'cached' && !keepInRam) return;

    // Prevent parallel multi-GB downloads that crash mobile WebViews
    if (this.isAnyEngineBusy() && cur.status !== 'downloading' && cur.status !== 'loading') {
      return;
    }

    this.clearIdleUnloadTimer();
    const worker = this.ensureWorker();
    const isAlreadyCached = cur.status === 'cached';

    this.updateModelState(spec.id, {
      status: isAlreadyCached ? 'loading' : 'downloading',
      progress: isAlreadyCached ? 15 : 2,
      error: null,
    });

    return new Promise<void>((resolve, reject) => {
      const existing = this.loadResolvers.get(spec.id) || [];
      existing.push({ resolve, reject });
      this.loadResolvers.set(spec.id, existing);
      worker.postMessage({
        type: 'load',
        modelId: spec.id,
        dtype: spec.dtype,
        downloadOnly: !keepInRam,
      });
    });
  }

  public async clearCachedModel(modelId?: string): Promise<void> {
    const spec = modelId ? getOfflineEngineSpec(modelId) : null;

    if (this.worker) {
      this.worker.postMessage({
        type: 'clear_cache',
        modelId: spec?.id,
        cacheMatchToken: spec?.cacheMatchToken,
      });
    } else if (typeof caches !== 'undefined') {
      try {
        const keys = await caches.keys();
        const tfCaches = keys.filter((k) => k.toLowerCase().includes('transformers'));
        if (spec) {
          for (const cacheName of tfCaches) {
            const cache = await caches.open(cacheName);
            const entries = await cache.keys();
            await Promise.all(
              entries
                .filter((req) => req.url.includes(spec.cacheMatchToken))
                .map((req) => cache.delete(req))
            );
          }
        } else {
          await Promise.all(tfCaches.map((k) => caches.delete(k)));
        }
      } catch {
        // ignore
      }
    }

    if (spec) {
      this.models[spec.id] = createEmptySingleState();
      if (spec.id === 'onnx-community/Qwen2.5-0.5B-Instruct') {
        try {
          window.localStorage.removeItem(LEGACY_QWEN05_CACHED_FLAG_KEY);
        } catch {}
      }
    } else {
      for (const s of OFFLINE_ENGINE_CATALOG) {
        this.models[s.id] = createEmptySingleState();
      }
      try {
        window.localStorage.removeItem(LEGACY_QWEN05_CACHED_FLAG_KEY);
      } catch {}
    }

    this.persistCachedFlags();
    this.notify();
  }

  public async generateReply(req: OfflineReplyRequest): Promise<OfflineReplyResult> {
    const lastUserMsg =
      [...req.messages].reverse().find((m) => m.role === 'user')?.content || '';

    // Pick selected model if downloaded/ready; otherwise pick highest-ranked downloaded engine
    await this.syncCachedStatusFromBrowserCache();
    const selectedSpec = getOfflineEngineSpec(this.selectedModelId);
    const selectedState = this.models[selectedSpec.id];
    const targetSpec =
      selectedState?.status === 'ready' || selectedState?.status === 'cached'
        ? selectedSpec
        : this.getBestDownloadedSpec();

    if (targetSpec) {
      try {
        if (this.models[targetSpec.id]?.status !== 'ready') {
          await this.downloadOrLoadModel(targetSpec.id);
        }
        if (req.signal?.aborted) {
          throw new DOMException('Aborted', 'AbortError');
        }

        const isFemale = req.characterId === 'jarvis-female';
        const callName = req.addressUserAs === 'sir' ? 'Sir' : 'Jagjit';
        const memorySnippet =
          req.memories && req.memories.length > 0
            ? `\nKnown user memories:\n${req.memories.slice(0, 6).join('\n')}`
            : '';

        const systemPrompt = isFemale
          ? `You are NOVA, a warm, caring, emotionally intelligent female AI friend talking with ${callName}. Reply naturally in the same language the user uses (Hindi, Hinglish, or English). Give clear, accurate, genuinely helpful answers. Never ask unsolicited questions about drinking water or eating food.${memorySnippet}`
          : `You are Jarvis, a sharp, loyal, warm male AI companion talking with ${callName}. Reply naturally in the same language the user uses (Hindi, Hinglish, or English). Give clear, accurate, genuinely helpful answers. Never ask unsolicited questions about drinking water or eating food.${memorySnippet}`;

        const recentTurns = req.messages.slice(-8).map((m) => ({
          role: m.role,
          content: m.content.slice(0, 1200),
        }));

        const requestId = `off_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        const worker = this.ensureWorker();

        const generated = await new Promise<string>((resolve, reject) => {
          const onAbort = () => {
            worker.postMessage({ type: 'abort', requestId });
            if (this.activeGen?.requestId === requestId) {
              this.activeGen = null;
            }
            reject(new DOMException('Aborted', 'AbortError'));
          };
          req.signal?.addEventListener('abort', onAbort, { once: true });

          this.activeGen = {
            requestId,
            onToken: req.onToken,
            resolve: (text) => {
              req.signal?.removeEventListener('abort', onAbort);
              resolve(text);
            },
            reject: (err) => {
              req.signal?.removeEventListener('abort', onAbort);
              reject(err);
            },
          };

          worker.postMessage({
            type: 'generate',
            requestId,
            modelId: targetSpec.id,
            dtype: targetSpec.dtype,
            messages: [{ role: 'system', content: systemPrompt }, ...recentTurns],
            maxNewTokens: 380,
          });
        });

        if (generated.trim().length > 0) {
          const dev = this.models[targetSpec.id]?.device === 'webgpu' ? 'WebGPU' : 'WASM';
          return {
            text: generated.trim(),
            engine: 'on-device-llm',
            modelLabel: `${targetSpec.name} (${dev})`,
          };
        }
      } catch (err: any) {
        if (err?.name === 'AbortError') throw err;
        // Seamlessly fall through to Instant Smart Offline Companion Engine so chat NEVER breaks offline
      }
    }

    // Tier 2: Instant Smart Offline Companion Engine (zero-download, always works)
    const fallbackText = generateSmartOfflineFallback({
      userText: lastUserMsg,
      characterId: req.characterId,
      addressUserAs: req.addressUserAs,
      language: req.language,
      memories: req.memories,
      modelDownloaded: Boolean(targetSpec),
    });

    // Stream word-by-word swiftly so offline UI & offline TTS feel live and fluid
    if (req.onToken) {
      const tokens = fallbackText.match(/\S+\s*/g) || [fallbackText];
      for (const tok of tokens) {
        if (req.signal?.aborted) {
          throw new DOMException('Aborted', 'AbortError');
        }
        req.onToken(tok);
        await new Promise((r) => setTimeout(r, 14));
      }
    }

    return {
      text: fallbackText,
      engine: 'instant-offline',
      modelLabel: 'NOVA Instant Offline Engine',
    };
  }
}

export const offlineAiController = new OfflineAiController();
