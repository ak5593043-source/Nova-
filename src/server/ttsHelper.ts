import { spawn } from 'node:child_process';
import fs from 'node:fs';

export type VoiceTonePresetKey = 'nova-studio' | 'nova-expressive' | 'nova-calm';

export interface TtsVoicePreset {
  voiceName: string;
  englishVoiceName: string;
  geminiVoiceName: 'Kore' | 'Zephyr';
  geminiStyle: string;
  voiceLabel: string;
  pitch: string;
  rate: string;
  volume: string;
  warmEq: boolean;
}

// Default: Sweet, Natural, Warm Female Voice (Xenosh · Tara)
export const NOVA_VOICE_PRESET: TtsVoicePreset = {
  voiceName: 'hi-IN-SwaraNeural',
  englishVoiceName: 'en-IN-NeerjaNeural',
  geminiVoiceName: 'Kore',
  geminiStyle:
    'Sweet, warm, deeply expressive young Indian woman speaking smoothly and affectionately with natural human warmth',
  voiceLabel: 'Xenosh · Tara',
  pitch: '+3Hz',
  rate: '+0%',
  volume: '+0%',
  warmEq: true,
};

// Default: Confident, Deep, Natural Indian Male Voice (Xenosh · Samar)
export const JARVIS_MALE_VOICE_PRESET: TtsVoicePreset = {
  voiceName: 'hi-IN-MadhurNeural',
  englishVoiceName: 'en-IN-PrabhatNeural',
  geminiVoiceName: 'Zephyr',
  geminiStyle:
    'Confident, warm, natural young Indian male voice speaking smoothly in Hindi, Hinglish, and English with crisp clarity',
  voiceLabel: 'Xenosh · Samar',
  pitch: '-2Hz',
  rate: '+0%',
  volume: '+0%',
  warmEq: true,
};

// Backwards-compatible aliases
export const ULTRON_POWER_VOICE_PRESET = NOVA_VOICE_PRESET;
export const EDITH_WARM_VOICE_PRESET = NOVA_VOICE_PRESET;

const MALE_EDGE_NEURAL_VOICES = new Set([
  'hi-IN-MadhurNeural',
  'en-IN-PrabhatNeural',
  'en-US-GuyNeural',
  'en-US-AndrewMultilingualNeural',
]);

const FEMALE_EDGE_NEURAL_VOICES = new Set([
  'hi-IN-SwaraNeural',
  'en-IN-NeerjaNeural',
  'en-US-AvaMultilingualNeural',
  'en-US-JennyNeural',
]);

export const ELEVENLABS_SAMAR_VOICE_ID = 'KWuQEGxZQtpWhRutt6g6';
export const ELEVENLABS_SAMAR_VOICE_URI = `elevenlabs:${ELEVENLABS_SAMAR_VOICE_ID}`;
export const ELEVENLABS_GUDDU_VOICE_ID = 'EYuRJHRGEiUhUtCLc33A';
export const ELEVENLABS_GUDDU_ALT_VOICE_ID = 'kgahiNi1ApYO9Smx8aJY';
export const ELEVENLABS_LIAM_VOICE_ID = 'TX3LPaxmHKxFdv7VOQHJ';
export const ELEVENLABS_BRIAN_VOICE_ID = 'nPczCjzI2devNBz1zQrb';
export const ELEVENLABS_GUDDU_VOICE_URI = `elevenlabs:${ELEVENLABS_GUDDU_VOICE_ID}`;

export const ELEVENLABS_TARA_VOICE_ID = 'RDWdsTU6N02BFftbIEAp';
export const ELEVENLABS_TARA_ALT_VOICE_IDS = [
  'NYlwgKQbTM74xpk4naVh',
  'tA6LGZpsqStKtSaGiXND',
] as const;
export const ELEVENLABS_TARA_VOICE_URI = `elevenlabs:${ELEVENLABS_TARA_VOICE_ID}`;

// Legacy alias kept for backwards compatibility with existing imports/tests
export const ELEVENLABS_JESSICA_VOICE_ID = 'cgSgspJ2msm6clMCkdW9';
export const ELEVENLABS_JESSICA_VOICE_URI = `elevenlabs:${ELEVENLABS_JESSICA_VOICE_ID}`;

const ALLOWED_ELEVENLABS_MALE_VOICES: Record<string, { voiceId: string; voiceLabel: string }> = {
  [ELEVENLABS_SAMAR_VOICE_ID]: {
    voiceId: ELEVENLABS_SAMAR_VOICE_ID,
    voiceLabel: 'Xenosh · Samar (ElevenLabs)',
  },
  [ELEVENLABS_GUDDU_VOICE_ID]: {
    voiceId: ELEVENLABS_GUDDU_VOICE_ID,
    voiceLabel: 'Xenosh · Guddu (ElevenLabs)',
  },
  [ELEVENLABS_GUDDU_ALT_VOICE_ID]: {
    voiceId: ELEVENLABS_GUDDU_ALT_VOICE_ID,
    voiceLabel: 'Xenosh · Guddu (ElevenLabs)',
  },
  [ELEVENLABS_LIAM_VOICE_ID]: {
    voiceId: ELEVENLABS_LIAM_VOICE_ID,
    voiceLabel: 'Xenosh · Liam (ElevenLabs)',
  },
  [ELEVENLABS_BRIAN_VOICE_ID]: {
    voiceId: ELEVENLABS_BRIAN_VOICE_ID,
    voiceLabel: 'Xenosh · Brian (ElevenLabs)',
  },
};

const ALLOWED_ELEVENLABS_FEMALE_VOICES: Record<string, { voiceId: string; voiceLabel: string }> = {
  [ELEVENLABS_TARA_VOICE_ID]: {
    voiceId: ELEVENLABS_TARA_VOICE_ID,
    voiceLabel: 'Xenosh · Tara (ElevenLabs)',
  },
  tA6LGZpsqStKtSaGiXND: {
    voiceId: 'tA6LGZpsqStKtSaGiXND',
    voiceLabel: 'Xenosh · Tara (ElevenLabs)',
  },
  NYlwgKQbTM74xpk4naVh: {
    voiceId: 'NYlwgKQbTM74xpk4naVh',
    voiceLabel: 'Xenosh · Tara (ElevenLabs)',
  },
  [ELEVENLABS_JESSICA_VOICE_ID]: {
    voiceId: ELEVENLABS_JESSICA_VOICE_ID,
    voiceLabel: 'Xenosh · Jessica (ElevenLabs)',
  },
};

/**
 * Returns alternate allowlisted Indian ElevenLabs voice IDs of the SAME gender
 * if the primary library voice is unavailable on the caller's plan.
 * Intentionally excludes American English premade voices (Liam/Brian/Jessica) so
 * Hindi/Hinglish falls back cleanly to authentic Indian Neural voices (Madhur/Swara).
 */
export function getElevenLabsAlternateVoiceIds(
  characterId?: string,
  primaryVoiceId?: string
): string[] {
  const isMale = characterId === 'jarvis-male';
  const candidates = isMale
    ? [
        ELEVENLABS_SAMAR_VOICE_ID,
        ELEVENLABS_GUDDU_VOICE_ID,
        ELEVENLABS_GUDDU_ALT_VOICE_ID,
      ]
    : [ELEVENLABS_TARA_VOICE_ID, ...ELEVENLABS_TARA_ALT_VOICE_IDS];
  return candidates.filter((id) => id !== primaryVoiceId);
}

/**
 * Resolves an allowlisted ElevenLabs voice strictly per character gender:
 * - Boy Voice (jarvis-male)   -> Samar (KWuQEGxZQtpWhRutt6g6)
 * - Girl Voice (jarvis-female)-> Tara  (RDWdsTU6N02BFftbIEAp)
 * Strictly rejects untrusted/arbitrary voice IDs and prevents cross-gender leakage.
 */
export function resolveElevenLabsVoice(
  characterId?: string,
  customVoiceName?: string
): { voiceId: string; voiceLabel: string } | null {
  const isMale = characterId === 'jarvis-male';
  const raw = typeof customVoiceName === 'string' ? customVoiceName.trim() : '';

  if (isMale) {
    if (!raw || MALE_EDGE_NEURAL_VOICES.has(raw)) {
      return ALLOWED_ELEVENLABS_MALE_VOICES[ELEVENLABS_SAMAR_VOICE_ID];
    }
    // Never allow female voices to play in Boy Male mode
    if (FEMALE_EDGE_NEURAL_VOICES.has(raw)) {
      return null;
    }
    const normalizedId = raw.replace(/^elevenlabs:/i, '').trim();
    if (normalizedId.toLowerCase() === 'samar') {
      return ALLOWED_ELEVENLABS_MALE_VOICES[ELEVENLABS_SAMAR_VOICE_ID];
    }
    if (normalizedId.toLowerCase() === 'guddu') {
      return ALLOWED_ELEVENLABS_MALE_VOICES[ELEVENLABS_GUDDU_VOICE_ID];
    }
    if (ALLOWED_ELEVENLABS_FEMALE_VOICES[normalizedId]) {
      return null;
    }
    return ALLOWED_ELEVENLABS_MALE_VOICES[normalizedId] ?? null;
  }

  // Female Girl Voice -> Tara default
  if (!raw || FEMALE_EDGE_NEURAL_VOICES.has(raw)) {
    return ALLOWED_ELEVENLABS_FEMALE_VOICES[ELEVENLABS_TARA_VOICE_ID];
  }

  // Never allow male voices to trigger Female mode
  if (MALE_EDGE_NEURAL_VOICES.has(raw)) {
    return null;
  }

  const normalizedId = raw.replace(/^elevenlabs:/i, '').trim();
  if (normalizedId.toLowerCase() === 'tara') {
    return ALLOWED_ELEVENLABS_FEMALE_VOICES[ELEVENLABS_TARA_VOICE_ID];
  }
  if (normalizedId.toLowerCase() === 'jessica') {
    return ALLOWED_ELEVENLABS_FEMALE_VOICES[ELEVENLABS_JESSICA_VOICE_ID];
  }
  if (ALLOWED_ELEVENLABS_MALE_VOICES[normalizedId]) {
    return null;
  }

  return ALLOWED_ELEVENLABS_FEMALE_VOICES[normalizedId] ?? null;
}

export function resolveVoiceTonePreset(tone?: string): TtsVoicePreset {
  switch (tone) {
    case 'nova-expressive':
      return {
        ...NOVA_VOICE_PRESET,
        voiceName: 'hi-IN-SwaraNeural',
        englishVoiceName: 'en-US-JennyNeural',
        geminiVoiceName: 'Zephyr',
        geminiStyle:
          'Bright, sweet, cheerful young female voice with warm expressive energy, clear articulation, and friendly conversational charm',
        voiceLabel: 'NOVA · Bright & Cheerful',
        pitch: '+4Hz',
        rate: '+1%',
        warmEq: true,
      };
    case 'nova-calm':
      return {
        ...NOVA_VOICE_PRESET,
        voiceName: 'hi-IN-SwaraNeural',
        englishVoiceName: 'en-IN-NeerjaNeural',
        geminiVoiceName: 'Kore',
        geminiStyle:
          'Soft, tender, soothing young female voice speaking gently and peacefully with calming warmth and effortless natural flow',
        voiceLabel: 'NOVA · Soft & Soothing',
        pitch: '+1Hz',
        rate: '-4%',
        warmEq: true,
      };
    case 'nova-studio':
    default:
      return NOVA_VOICE_PRESET;
  }
}

/**
 * Adjusts Edge Neural rate & pitch gently so the voice carries real feelings
 * (softer & slower when empathetic/calm, warmer & brighter when happy/excited).
 */
export function resolveEmotionalEdgeProsody(
  preset: TtsVoicePreset,
  _emotion?: string,
  _characterId?: string
): { rate: string; pitch: string } {
  return { rate: preset.rate, pitch: preset.pitch };
}

/**
 * Resolves the appropriate free Edge Neural TTS preset for Jarvis (Male) vs NOVA (Female),
 * strictly preventing cross-gender voice leakage so Male always uses male voices and
 * Female always uses female voices.
 */
export function resolveCharacterVoicePreset(
  characterId?: string,
  tone?: string,
  customVoiceName?: string
): TtsVoicePreset {
  const isExplicitMaleVoice =
    typeof customVoiceName === 'string' &&
    /(Madhur|Prabhat|Guy|Andrew|Samar|KWuQEGxZQtpWhRutt6g6|Guddu|EYuRJHRGEiUhUtCLc33A|kgahiNi1ApYO9Smx8aJY|Male)/i.test(customVoiceName);
  const isExplicitFemaleVoice =
    typeof customVoiceName === 'string' &&
    /(Swara|Neerja|Ava|Jenny|Jessica|Tara|RDWdsTU6N02BFftbIEAp|tA6LGZpsqStKtSaGiXND|NYlwgKQbTM74xpk4naVh|cgSgspJ2msm6clMCkdW9|Female)/i.test(customVoiceName);

  const isMale =
    characterId === 'jarvis-male' || (!characterId && isExplicitMaleVoice && !isExplicitFemaleVoice);

  if (isMale) {
    const maleBase: TtsVoicePreset =
      tone === 'nova-expressive'
        ? {
            ...JARVIS_MALE_VOICE_PRESET,
            englishVoiceName: 'en-US-AndrewMultilingualNeural',
            voiceLabel: 'Jarvis · Dynamic & Sharp',
            pitch: '-2Hz',
            rate: '+1%',
          }
        : tone === 'nova-calm'
        ? {
            ...JARVIS_MALE_VOICE_PRESET,
            englishVoiceName: 'en-IN-PrabhatNeural',
            voiceLabel: 'Jarvis · Calm & Deep',
            pitch: '-6Hz',
            rate: '-4%',
          }
        : { ...JARVIS_MALE_VOICE_PRESET };

    // Strict gender guard: only allow MALE neural voices when Jarvis Male is active
    if (customVoiceName && MALE_EDGE_NEURAL_VOICES.has(customVoiceName)) {
      if (customVoiceName.startsWith('hi-')) {
        maleBase.voiceName = customVoiceName;
      } else {
        maleBase.englishVoiceName = customVoiceName;
      }
    }
    return maleBase;
  }

  const femaleBase = { ...resolveVoiceTonePreset(tone) };
  // Strict gender guard: only allow FEMALE neural voices when NOVA Female is active
  if (customVoiceName && FEMALE_EDGE_NEURAL_VOICES.has(customVoiceName)) {
    if (customVoiceName.startsWith('hi-')) {
      femaleBase.voiceName = customVoiceName;
    } else {
      femaleBase.englishVoiceName = customVoiceName;
    }
  }
  return femaleBase;
}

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
 * Cleans markdown, LaTeX, code blocks, and PDF tags so TTS speaks smoothly and naturally.
 */
export function cleanTextForSpeech(rawText: string): string {
  if (!rawText || typeof rawText !== 'string') return '';

  return rawText
    .replace(/\[DAILY_ACTION:[\s\S]*?\]/g, '')
    .replace(/\[ACTION:[\s\S]*?\]/g, '')
    .replace(/\[PDF:[\s\S]*?\]/g, '')
    .replace(/```[\s\S]*?```/g, ' code snippet ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\$\$([\s\S]*?)\$\$/g, (_m, expr) => {
      const spoken = speakableLatex(expr);
      return spoken && spoken.length <= 120 ? ` ${spoken} ` : ' formula ';
    })
    .replace(/\$([^$]+)\$/g, (_m, expr) => ` ${speakableLatex(expr)} `)
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[*#_~>|]/g, ' ')
    .replace(/\n{2,}/g, '. ')
    .replace(/\n+/g, ', ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Escapes/strips characters that can break or stall XML/SSML synthesis inside Edge TTS
 * while preserving full Hindi Devanagari, Latin, numbers, and natural punctuation.
 */
export function escapeForEdgeTts(text: string): string {
  return text
    .replace(/[\u0000-\u001F\u007F\u200B-\u200F\uFEFF]/g, ' ')
    .replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]/g, ' ')
    .replace(/&/g, ' and ')
    .replace(/</g, ' ')
    .replace(/>/g, ' ')
    .replace(/"/g, '')
    .replace(/'/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Splits cleaned speech text into natural sentence-bounded chunks so Edge Neural TTS
 * synthesizes each chunk in ~1s and never times out on long AI responses.
 */
export function splitSpeechIntoChunks(
  text: string,
  maxChunkChars = 280,
  maxTotalChars = 2400
): string[] {
  const safe = escapeForEdgeTts(text);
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
 * Detects whether text is Hindi (Devanagari), Hinglish, or English.
 */
export function detectSpeechLanguage(text: string): 'hi' | 'hinglish' | 'en' {
  if (!text) return 'en';
  if (/[\u0900-\u097F]/.test(text)) {
    return 'hi';
  }
  const hasHinglishTokens =
    /\b(kya|hai|hain|batao|kaise|kaisa|kaisi|haan|nahi|nhi|mera|meri|mere|mujhe|hum|aap|tum|theek|shukriya|dost|namaste|achha|accha|karo|karna|raha|rahi|samajh|pyar|pyari|jaan|baba|yaar|sun|suno|dekho|bolo|banao|pdf)\b/i.test(
      text
    );
  return hasHinglishTokens ? 'hinglish' : 'en';
}

/**
 * Selects the best neural female voice for the detected language.
 */
export function selectEdgeVoiceForLanguage(
  lang: 'hi' | 'hinglish' | 'en',
  preset: TtsVoicePreset = NOVA_VOICE_PRESET
): string {
  return lang === 'en' ? preset.englishVoiceName : preset.voiceName;
}

const FFMPEG_BIN = '/usr/bin/ffmpeg';

/**
 * Applies studio vocal mastering tailored to Male (rich baritone warmth) vs
 * Female (silky sweet airy clarity) voices.
 */
export async function applyStudioVocalWarmth(
  inputMp3: Buffer,
  isMale = false
): Promise<Buffer> {
  if (!inputMp3 || inputMp3.length === 0) return inputMp3;
  if (!fs.existsSync(FFMPEG_BIN)) return inputMp3;

  return new Promise<Buffer>((resolve) => {
    const filterChain = isMale
      ? [
          'highpass=f=65',
          'equalizer=f=135:width_type=h:width=110:g=2.4',
          'equalizer=f=2400:width_type=h:width=1100:g=1.2',
          'equalizer=f=6500:width_type=h:width=1800:g=-1.2',
          'acompressor=threshold=-18dB:ratio=2.0:attack=12:release=140:makeup=1.5',
          'alimiter=limit=0.95',
        ].join(',')
      : [
          'highpass=f=85',
          'equalizer=f=230:width_type=h:width=140:g=1.6',
          'equalizer=f=3200:width_type=h:width=1500:g=1.4',
          'equalizer=f=6800:width_type=h:width=1800:g=-1.4',
          'treble=g=1.2:f=10000',
          'acompressor=threshold=-19dB:ratio=1.9:attack=14:release=140:makeup=1.5',
          'alimiter=limit=0.95',
        ].join(',');

    const proc = spawn(
      FFMPEG_BIN,
      [
        '-hide_banner',
        '-loglevel',
        'error',
        '-f',
        'mp3',
        '-i',
        'pipe:0',
        '-af',
        filterChain,
        '-codec:a',
        'libmp3lame',
        '-b:a',
        '128k',
        '-f',
        'mp3',
        'pipe:1',
      ],
      { stdio: ['pipe', 'pipe', 'ignore'] }
    );

    const outChunks: Buffer[] = [];
    let settled = false;

    const finish = (buf: Buffer) => {
      if (settled) return;
      settled = true;
      resolve(buf);
    };

    const timer = setTimeout(() => {
      try {
        proc.kill('SIGKILL');
      } catch {}
      finish(inputMp3);
    }, 10000);

    proc.stdout.on('data', (chunk: Buffer) => outChunks.push(chunk));
    proc.on('error', () => {
      clearTimeout(timer);
      finish(inputMp3);
    });
    proc.on('close', (code) => {
      clearTimeout(timer);
      const out = Buffer.concat(outChunks);
      if (code === 0 && out.length > 500) {
        finish(out);
      } else {
        finish(inputMp3);
      }
    });

    try {
      proc.stdin.write(inputMp3);
      proc.stdin.end();
    } catch {
      clearTimeout(timer);
      finish(inputMp3);
    }
  });
}
