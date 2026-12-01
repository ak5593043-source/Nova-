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

// Default: Sweet, Natural, Warm Female NOVA Voice (Gemini 3.8 Kore + AvaMultilingual / SwaraNeural fallback)
export const NOVA_VOICE_PRESET: TtsVoicePreset = {
  voiceName: 'hi-IN-SwaraNeural',
  englishVoiceName: 'en-US-AvaMultilingualNeural',
  geminiVoiceName: 'Kore',
  geminiStyle:
    'Sweet, warm, natural young Indian woman speaking smoothly and affectionately with a gentle smile, soft clarity, and lively conversational rhythm',
  voiceLabel: 'NOVA · Sweet & Natural',
  pitch: '+3Hz',
  rate: '-2%',
  volume: '+0%',
  warmEq: true,
};

// Backwards-compatible aliases
export const ULTRON_POWER_VOICE_PRESET = NOVA_VOICE_PRESET;
export const EDITH_WARM_VOICE_PRESET = NOVA_VOICE_PRESET;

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
 * Applies silky, sweet vocal mastering (clean low-cut, gentle vocal warmth, airy clarity,
 * de-essing smoothing, and soft compression) tailored for NOVA's female voice.
 */
export async function applyStudioVocalWarmth(inputMp3: Buffer): Promise<Buffer> {
  if (!inputMp3 || inputMp3.length === 0) return inputMp3;
  if (!fs.existsSync(FFMPEG_BIN)) return inputMp3;

  return new Promise<Buffer>((resolve) => {
    const filterChain = [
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
