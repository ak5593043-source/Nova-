import type { CharacterId } from '../types/character.ts';

export const OFFLINE_MODEL_ID = 'onnx-community/Qwen2.5-0.5B-Instruct';
export const OFFLINE_MODEL_DISPLAY_NAME = 'Qwen 2.5 · 0.5B Offline';
export const OFFLINE_MODEL_SIZE_LABEL = '~380 MB';
const OFFLINE_MODEL_CACHED_FLAG_KEY = 'nova_offline_qwen25_cached_v1';

export type OfflineModelStatus =
  | 'not-downloaded'
  | 'cached'
  | 'downloading'
  | 'loading'
  | 'ready'
  | 'error';

export interface OfflineModelState {
  status: OfflineModelStatus;
  progress: number; // 0..100
  file: string;
  device: 'webgpu' | 'wasm' | null;
  error: string | null;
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
  const pctHi = text.match(/(\d+(?:\.\d+)?)\s*(?:ka|ke|ki)\s*(\d+(?:\.\d+)?)\s*(?:%|percent|pratishat)/i);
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
      if (from.startsWith('km') && (to.startsWith('mi'))) {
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
  const { userText, characterId, addressUserAs = 'name', language, memories = [], modelDownloaded = false } = params;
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
    const timeStr = now.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true });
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
      const top = memories.slice(0, 6).map((m) => `- ${m.replace(/^\[[^\]]+\]\s*/, '')}`).join('\n');
      return lang === 'en'
        ? `Of course I remember you, ${callName}! Here is what I have saved locally:\n${top}`
        : `Haan ${callName}, mujhe yaad hai! Mere paas tumhare bare mein yeh baatein saved hain:\n${top}`;
    }
    return lang === 'en'
      ? `You're ${callName}, and I'm ${selfName} — your personal companion. Tell me anything you want me to remember and I'll keep it saved locally even offline.`
      : `${callName}, tumhara naam mujhe ache se yaad hai! Agar kuch aur yaad rakhwana ho toh bata do, offline mein bhi safe rahega.`;
  }

  // 5. Greetings & How are you
  if (/^(hi|hello|hey|hii+|namaste|namaskar|assalam|good morning|good evening|good night|kaise ho|kaisi ho|kya haal|how are you|sup|yo)\b/i.test(lower)) {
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

  // 6. Emotional support (sad, stressed, lonely, tired, anxious)
  if (/\b(sad|udas|udaas|depressed|lonely|akela|akeli|stressed|tension|pareshan|thak gaya|tired|cry|rona|heartbreak|mood off|bura lag|dukhi|anxious|worried)\b/i.test(lower)) {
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
  if (/\b(thank you|thanks|shukriya|dhanyawad|love you|best friend|awesome|great|mast|badhiya|khush|happy|excited|jeeta|selected|passed)\b/i.test(lower)) {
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
  if (/\b(who are you|tum kaun ho|aap kaun|your name|tumhara naam|what can you do|kya kar sakte|kya kar sakti)\b/i.test(lower)) {
    return lang === 'en'
      ? `I'm **${selfName}**, your personal AI companion, ${callName}. Even in Offline Mode, I can chat with you, solve math & unit conversions, help with coding/study topics, remember your preferences, and speak out loud via offline TTS.`
      : `Main **${selfName}** hoon, ${callName} — ${isFemale ? 'tumhari apni' : 'tumhara apna'} AI dost! Offline mode mein bhi main baat kar ${isFemale ? 'sakti' : 'sakta'} hoon, math/calculations solve kar ${isFemale ? 'sakti' : 'sakta'} hoon, coding/study mein help aur offline voice (TTS) se bol ${isFemale ? 'sakti' : 'sakta'} hoon.`;
  }

  // 9. Practical Knowledge & Coding Quick-Answers
  if (/\b(python|javascript|typescript|react|html|css|sql|git|loop|function|array|api|dsa|algorithm)\b/i.test(lower)) {
    if (/\bpython\b/i.test(lower)) {
      return `${callName}, Python mein quick reference:\n\`\`\`python\n# Function + List Comprehension\ndef greet(name: str) -> str:\n    return f"Hello, {name}!"\n\nsquares = [x * x for x in range(1, 6)]\nprint(greet("${callName}"), squares)\n\`\`\`\nAgar koi specific error ya topic samajhna hai toh exact code/sawaaal likho — ya Settings → Offline AI se **Qwen 2.5 Offline Model** download kar lo taaki har complex coding question 100% offline deep level par solve ho sake!`;
    }
    if (/\breact\b/i.test(lower)) {
      return `${callName}, React ka clean state + effect pattern:\n\`\`\`tsx\nimport { useState, useEffect } from 'react';\n\nexport function Counter() {\n  const [count, setCount] = useState(0);\n  useEffect(() => {\n    document.title = \`Count: \${count}\`;\n  }, [count]);\n  return <button onClick={() => setCount(c => c + 1)}>Count: {count}</button>;\n}\n\`\`\`\nKisi specific hook ya bug ke baare mein puchna ho toh batao!`;
    }
    if (/\bgit\b/i.test(lower)) {
      return `${callName}, essential Git commands:\n- \`git status\` — changed files dekho\n- \`git add .\` — changes stage karo\n- \`git commit -m "message"\` — commit save karo\n- \`git push origin main\` — GitHub par push karo\n- \`git pull --rebase\` — latest changes lao`;
    }
  }

  // 10. Study / Productivity / Motivation / Routine planning
  if (/\b(study|padhai|exam|plan|schedule|routine|focus|motivation|motivate|procrastinat|productivity|timetable)\b/i.test(lower)) {
    return lang === 'en'
      ? `Here is a focused 3-step plan for you, ${callName}:\n1. **Pick 1 top priority** — ignore everything else for the next 25 minutes (Pomodoro).\n2. **Phone away & active recall** — write key points from memory instead of just rereading.\n3. **5-minute reset** — stretch, step away, then start the next 25-minute block.\n\nTell me the exact subject or goal and I'll break it down with you!`
      : `${callName}, ek solid aur simple focus plan follow karo:\n1. **Sirf 1 sabse zaroori topic chuno** — agle 25 minute sirf usi par focus karo.\n2. **Active practice karo** — sirf padhne ke bajaye main points khud likho ya bol kar revise karo.\n3. **5 minute break lo**, phir agla 25-minute slot shuru karo.\n\nApna exact subject ya goal batao, milkar usko easy bana dete hain!`;
  }

  // 11. Natural conversational fallback + gentle one-time guidance to download full Qwen 2.5 offline LLM
  const modelTipEn = modelDownloaded
    ? ''
    : `\n\n*(Tip: Download the built-in **Qwen 2.5 Offline AI Model** once in Settings → Offline AI for full generative ChatGPT-style offline answers anytime without internet.)*`;
  const modelTipHi = modelDownloaded
    ? ''
    : `\n\n*(Tip: Ek baar Settings → Offline AI se **Qwen 2.5 Offline Model** download kar lo, phir bina internet ke bhi har topic par ekdum smart, full AI answers milenge!)*`;

  if (lang === 'en') {
    return `${callName}, I heard you clearly ("${clean.slice(0, 90)}${clean.length > 90 ? '...' : ''}"). Right now I'm running in lightweight Instant Offline mode, so I can immediately help with math, conversions, time, saved memory, study plans, and casual conversation.${modelTipEn}`;
  }

  return `${callName}, maine tumhari baat sun li! Abhi main Instant Offline mode mein hoon — isme main math, date/time, saved memories, study plans aur friendly baat-cheet turant kar ${isFemale ? 'sakti' : 'sakta'} hoon. Thoda detail mein batao tum kis cheez mein help chahte ho?${modelTipHi}`;
}

// ============================================================================
// ON-DEVICE NEURAL LLM WORKER MANAGER (Qwen 2.5 0.5B Instruct via Transformers.js)
// ============================================================================

class OfflineAiController {
  private worker: Worker | null = null;
  private state: OfflineModelState = {
    status: 'not-downloaded',
    progress: 0,
    file: '',
    device: null,
    error: null,
  };
  private listeners = new Set<(state: OfflineModelState) => void>();
  private loadResolvers: Array<{ resolve: () => void; reject: (err: Error) => void }> = [];
  private activeGen: {
    requestId: string;
    onToken?: (delta: string) => void;
    resolve: (text: string) => void;
    reject: (err: Error) => void;
  } | null = null;

  constructor() {
    if (typeof window !== 'undefined') {
      try {
        if (window.localStorage.getItem(OFFLINE_MODEL_CACHED_FLAG_KEY) === '1') {
          this.state = { ...this.state, status: 'cached', progress: 100 };
        }
      } catch {
        // ignore storage restrictions
      }
      void this.syncCachedStatusFromBrowserCache();
    }
  }

  public getState(): OfflineModelState {
    return { ...this.state };
  }

  public subscribe(listener: (state: OfflineModelState) => void): () => void {
    this.listeners.add(listener);
    listener(this.getState());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(patch: Partial<OfflineModelState>) {
    this.state = { ...this.state, ...patch };
    const snapshot = this.getState();
    this.listeners.forEach((fn) => fn(snapshot));
  }

  public async syncCachedStatusFromBrowserCache(): Promise<boolean> {
    if (typeof caches === 'undefined') return this.state.status === 'cached' || this.state.status === 'ready';
    try {
      const cacheNames = await caches.keys();
      const tfCaches = cacheNames.filter((n) => n.toLowerCase().includes('transformers'));
      for (const name of tfCaches) {
        const cache = await caches.open(name);
        const keys = await cache.keys();
        const hasQwenModel = keys.some(
          (req) => req.url.includes('Qwen2.5-0.5B-Instruct') && req.url.includes('.onnx')
        );
        if (hasQwenModel) {
          try {
            window.localStorage.setItem(OFFLINE_MODEL_CACHED_FLAG_KEY, '1');
          } catch {}
          if (this.state.status === 'not-downloaded') {
            this.emit({ status: 'cached', progress: 100, error: null });
          }
          return true;
        }
      }
    } catch {
      // ignore Cache API errors in restricted contexts
    }
    return this.state.status === 'cached' || this.state.status === 'ready';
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

      if (data.type === 'progress') {
        const rawProgress = typeof data.progress === 'number' ? data.progress : this.state.progress;
        const pct = Math.max(0, Math.min(100, Math.round(rawProgress)));
        const nextStatus: OfflineModelStatus =
          data.status === 'initiate' || data.status === 'download' || data.status === 'progress'
            ? this.state.status === 'cached'
              ? 'loading'
              : 'downloading'
            : 'loading';
        this.emit({
          status: nextStatus,
          progress: pct,
          file: typeof data.file === 'string' ? data.file.split('/').pop() || data.file : '',
          error: null,
        });
        return;
      }

      if (data.type === 'ready') {
        try {
          window.localStorage.setItem(OFFLINE_MODEL_CACHED_FLAG_KEY, '1');
        } catch {}
        this.emit({
          status: 'ready',
          progress: 100,
          file: '',
          device: data.device === 'webgpu' ? 'webgpu' : 'wasm',
          error: null,
        });
        const pending = this.loadResolvers.splice(0);
        pending.forEach((p) => p.resolve());
        return;
      }

      if (data.type === 'load_error') {
        const errMsg = String(data.error || 'Could not load offline AI model.');
        this.emit({ status: 'error', error: errMsg });
        const pending = this.loadResolvers.splice(0);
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
        gen.resolve(typeof data.text === 'string' ? data.text : '');
        return;
      }

      if (data.type === 'generate_error' && this.activeGen && data.requestId === this.activeGen.requestId) {
        const gen = this.activeGen;
        this.activeGen = null;
        gen.reject(new Error(String(data.error || 'Offline generation failed')));
        return;
      }

      if (data.type === 'cache_cleared') {
        try {
          window.localStorage.removeItem(OFFLINE_MODEL_CACHED_FLAG_KEY);
        } catch {}
        this.emit({ status: 'not-downloaded', progress: 0, file: '', device: null, error: null });
      }
    };

    worker.onerror = (err) => {
      const message = err?.message || 'Offline AI worker crashed.';
      this.emit({ status: 'error', error: message });
      const pending = this.loadResolvers.splice(0);
      pending.forEach((p) => p.reject(new Error(message)));
      if (this.activeGen) {
        const gen = this.activeGen;
        this.activeGen = null;
        gen.reject(new Error(message));
      }
    };

    this.worker = worker;
    return worker;
  }

  public async downloadOrLoadModel(): Promise<void> {
    if (this.state.status === 'ready') return;
    const worker = this.ensureWorker();
    const isAlreadyCached = this.state.status === 'cached';

    this.emit({
      status: isAlreadyCached ? 'loading' : 'downloading',
      progress: isAlreadyCached ? 15 : 2,
      error: null,
    });

    return new Promise<void>((resolve, reject) => {
      this.loadResolvers.push({ resolve, reject });
      worker.postMessage({ type: 'load' });
    });
  }

  public async clearCachedModel(): Promise<void> {
    if (this.worker) {
      this.worker.postMessage({ type: 'clear_cache' });
    } else if (typeof caches !== 'undefined') {
      try {
        const keys = await caches.keys();
        await Promise.all(
          keys
            .filter((k) => k.toLowerCase().includes('transformers'))
            .map((k) => caches.delete(k))
        );
      } catch {}
    }
    try {
      window.localStorage.removeItem(OFFLINE_MODEL_CACHED_FLAG_KEY);
    } catch {}
    this.emit({ status: 'not-downloaded', progress: 0, file: '', device: null, error: null });
  }

  public async generateReply(req: OfflineReplyRequest): Promise<OfflineReplyResult> {
    const lastUserMsg =
      [...req.messages].reverse().find((m) => m.role === 'user')?.content || '';

    // Check if the real on-device Qwen 2.5 neural model is ready or cached locally
    const canUseNeuralLlm =
      this.state.status === 'ready' ||
      this.state.status === 'cached' ||
      (await this.syncCachedStatusFromBrowserCache());

    if (canUseNeuralLlm) {
      try {
        if (this.state.status !== 'ready') {
          await this.downloadOrLoadModel();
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
          ? `You are NOVA, a warm, caring, emotionally intelligent female AI friend talking with ${callName}. Reply naturally in the same language the user uses (Hindi, Hinglish, or English). Keep answers clear, genuinely helpful, warm, and human-like. Never ask unsolicited questions about drinking water or eating food.${memorySnippet}`
          : `You are Jarvis, a sharp, loyal, warm male AI companion talking with ${callName}. Reply naturally in the same language the user uses (Hindi, Hinglish, or English). Keep answers clear, genuinely helpful, and friendly. Never ask unsolicited questions about drinking water or eating food.${memorySnippet}`;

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
            messages: [{ role: 'system', content: systemPrompt }, ...recentTurns],
            maxNewTokens: 320,
          });
        });

        if (generated.trim().length > 0) {
          return {
            text: generated.trim(),
            engine: 'on-device-llm',
            modelLabel: `${OFFLINE_MODEL_DISPLAY_NAME} (${this.state.device === 'webgpu' ? 'WebGPU' : 'WASM'})`,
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
      modelDownloaded: canUseNeuralLlm,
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
