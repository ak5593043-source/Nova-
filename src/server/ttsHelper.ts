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

export type SpeechEmotion =
  | 'excited'
  | 'warm'
  | 'empathetic'
  | 'curious'
  | 'playful'
  | 'urgent'
  | 'calm'
  | 'neutral';

/**
 * Infers the emotional delivery tone of a reply (Hindi, Hinglish, English, emojis, punctuation)
 * so ElevenLabs adjusts stability, style exaggeration, and pacing dynamically instead of speaking flatly.
 */
export function inferSpeechEmotion(rawText: string): SpeechEmotion {
  if (!rawText || typeof rawText !== 'string') return 'neutral';
  const t = rawText.trim();
  const lower = t.toLowerCase();

  // 1. Urgent / alert / warning tone (clear, firm, crisp)
  if (
    /⚠️|🚨|⛔|❗/.test(t) ||
    /\b(warning|alert|urgent|danger|error|failed|blocked|stop|ruk\s*jao|dhyan\s*rakho|dhyan\s*se|otp|password|pin|bank|upi|security)\b|चेतावनी|सावधान|खतरा|रुक|गलती|ज़रूरी|जरूरी/i.test(
      lower
    )
  ) {
    return 'urgent';
  }

  // 2. Empathetic / gentle / sad / comforting / bedtime tone (soft, slower, caring)
  if (
    /😔|😢|😭|💔|🫂|🌙|😴|🙏/.test(t) ||
    /\b(sorry|maaf|apolog|sad|bura\s*laga|chinta\s*mat|tension\s*mat|pareshan|dukh|thak|good\s*night|sweet\s*dreams|neend|aaram|so\s*jao|rest\s*well|take\s*care|khayal\s*rakhna)\b|माफ़|माफ|दुख|चिंता\s*मत|अच्छी\s*नींद|रात्रि|आराम|ख्याल\s*रखना|सॉरी/i.test(
      lower
    )
  ) {
    return 'empathetic';
  }

  // 3. Playful / humorous / teasing tone (bouncy, expressive)
  if (
    /😂|🤣|😄|😜|😉|😎|🙃/.test(t) ||
    /\b(haha|hehe|lol|lmao|joke|mazak|funny|arre\s*yaar|oye|pagal|mast\s*hai|kamaal|chutkula)\b|मज़ाक|मजाक|हंसी|हाहा|अरे\s*यार|कमाल/i.test(
      lower
    )
  ) {
    return 'playful';
  }

  // 4. Excited / celebratory / high-energy tone (lively pitch variation)
  if (
    /🎉|🥳|🔥|🚀|✨|💯|🤩|👏/.test(t) ||
    /\b(congrats|congratulations|awesome|amazing|brilliant|fantastic|boom|yay|woohoo|shabaash|shabash|wah|waah|maza\s*aa\s*gaya|badhai|jeete|victory|success|completed|ban\s*gaya|ho\s*gaya!)\b|बधाई|शाबाश|वाह|मज़ा\s*आ\s*गया|जबरदस्त|शानदार|कमाल\s*कर\s*दिया/i.test(
      lower
    ) ||
    (t.match(/!/g)?.length || 0) >= 2
  ) {
    return 'excited';
  }

  // 5. Warm / affectionate / greeting / gratitude tone (smiling, soft warmth)
  if (
    /😊|🥰|❤️|💛|💖|🌸|☀️|🤗/.test(t) ||
    /\b(namaste|namaskar|hello|hey|hi\b|good\s*morning|good\s*evening|good\s*afternoon|kaise\s*ho|kaisi\s*ho|shukriya|dhanyavaad|thank\s*you|thanks|welcome|pyar|pyara|pyari|accha\s*laga|achha\s*laga|khush|dost|meri\s*jaan|sweet)\b|नमस्ते|नमस्कार|कैसे\s*हो|कैसी\s*हो|शुक्रिया|धन्यवाद|प्यार|अच्छा\s*लगा|सुप्रभात|स्वागत/i.test(
      lower
    )
  ) {
    return 'warm';
  }

  // 6. Calm / reflective / poetic / storytelling tone (smooth, soothing cadence)
  if (
    /🍃|🌊|🌌|🕯️|🧘|☕/.test(t) ||
    /\b(calm|peace|relax|breathe|shayari|kavita|poetry|poem|story|kahani|zindagi|mehsoos|khamoshi|sukoon|shaanti|shanti|dheere|socho|deep)\b|शांति|सुकून|ज़िंदगी|जिंदगी|कहानी|कविता|शायरी|खामोशी|महसूस|आराम\s*से/i.test(
      lower
    )
  ) {
    return 'calm';
  }

  // 7. Curious / conversational question tone (rising natural intonation)
  if (/\?/.test(t) || /\b(kya\s*lagta|batao|bataiye|kais[ea]|kyun|kyu|kab|kahan|what\s+do\s+you\s+think)\b|बताओ|बताइए|क्या\s*लगता|क्यों|कब|कहाँ/i.test(lower)) {
    return 'curious';
  }

  // Single exclamation mark gives a gentle expressive lift
  if (/!/.test(t)) {
    return 'warm';
  }

  return 'neutral';
}
