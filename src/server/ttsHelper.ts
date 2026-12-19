import { spawn } from 'node:child_process';
import fs from 'node:fs';
import {
  DEFAULT_BOY_VOICE_URI,
  DEFAULT_GIRL_VOICE_URI,
  normalizeStudioVoiceURIForCharacter,
  parseStudioVoiceMeta,
  type GeminiPrebuiltVoiceName,
  type StudioVoiceURI,
} from '../utils/studioVoices.ts';

export type { GeminiPrebuiltVoiceName, StudioVoiceURI };
export { DEFAULT_BOY_VOICE_URI, DEFAULT_GIRL_VOICE_URI };

export type VoiceTonePresetKey = 'nova-studio' | 'nova-expressive' | 'nova-calm';

export interface GeminiStudioModelConfig {
  model: string;
  supportsSpeechMetadata: boolean;
}

export const GEMINI_STUDIO_TTS_MODELS: ReadonlyArray<GeminiStudioModelConfig> = [
  { model: 'gemini-3.8-flash-tts', supportsSpeechMetadata: true },
  { model: 'gemini-3.8-flash-lite-tts', supportsSpeechMetadata: true },
  { model: 'gemini-3.1-flash-tts-preview', supportsSpeechMetadata: false },
];

export interface GeminiStudioVoiceResolution {
  voiceName: GeminiPrebuiltVoiceName;
  voiceURI: StudioVoiceURI;
  displayLabel: string;
  gender: 'male' | 'female';
  style: string;
}

export interface TtsVoicePreset {
  voiceName: string;
  englishVoiceName: string;
  geminiVoiceName: GeminiPrebuiltVoiceName;
  geminiStyle: string;
  voiceLabel: string;
  pitch: string;
  rate: string;
  volume: string;
  warmEq: boolean;
}

// Default Girl Backup Multilingual Voice (Xenosh · Meera)
export const NOVA_VOICE_PRESET: TtsVoicePreset = {
  voiceName: 'en-US-AvaMultilingualNeural',
  englishVoiceName: 'en-US-AvaMultilingualNeural',
  geminiVoiceName: 'Aoede',
  geminiStyle:
    'Warm, melodic, affectionate young woman speaking smoothly and naturally with rich human warmth',
  voiceLabel: 'Xenosh · Meera (Girl)',
  pitch: '+1Hz',
  rate: '+0%',
  volume: '+0%',
  warmEq: true,
};

// Default Boy Backup Multilingual Voice (Xenosh · Arjun)
export const JARVIS_MALE_VOICE_PRESET: TtsVoicePreset = {
  voiceName: 'en-US-BrianMultilingualNeural',
  englishVoiceName: 'en-US-BrianMultilingualNeural',
  geminiVoiceName: 'Charon',
  geminiStyle:
    'Deep, charismatic, warm young male voice speaking smooth, effortless Hindi, Hinglish, and English with crisp clarity',
  voiceLabel: 'Xenosh · Arjun (Boy)',
  pitch: '+0Hz',
  rate: '+2%',
  volume: '+0%',
  warmEq: true,
};

const MALE_EDGE_NEURAL_VOICES = new Set([
  'en-US-BrianMultilingualNeural',
  'en-US-AndrewMultilingualNeural',
  'en-US-GuyNeural',
  'en-AU-WilliamMultilingualNeural',
]);

const FEMALE_EDGE_NEURAL_VOICES = new Set([
  'en-US-AvaMultilingualNeural',
  'en-US-EmmaMultilingualNeural',
  'en-US-JennyNeural',
]);

/**
 * Single source of truth for Xenosh's Studio Voices (Gemini Studio TTS).
 * Enforces strict gender lock and auto-upgrades any legacy/unknown URI cleanly:
 * - Boy (jarvis-male):  Arjun (Charon, default), Rohan (Orus), Vikram (Alnilam), Aarav (Puck), Kabir (Fenrir)
 * - Girl (jarvis-female): Meera (Aoede, default), Tara (Sulafat), Diya (Leda), Zoya (Zephyr), Ananya (Kore)
 */
export function resolveGeminiStudioVoice(
  characterId?: string,
  customVoiceName?: string,
  voiceTone?: string
): GeminiStudioVoiceResolution {
  const isMale = characterId === 'jarvis-male';
  const normalizedUri = normalizeStudioVoiceURIForCharacter(characterId, customVoiceName);
  const meta = parseStudioVoiceMeta(normalizedUri)!;

  const toneNuance =
    voiceTone === 'nova-expressive'
      ? 'lively, expressive, warm, and upbeat'
      : voiceTone === 'nova-calm'
      ? 'soft, soothing, calm, and unhurried'
      : 'smooth, warm, crystal-clear, and natural studio-grade';

  return {
    voiceName: meta.voiceName,
    voiceURI: meta.uri,
    displayLabel: isMale ? `Xenosh · ${meta.shortName} (Boy)` : `Xenosh · ${meta.shortName} (Girl)`,
    gender: isMale ? 'male' : 'female',
    style: `${meta.style}, with ${toneNuance} studio delivery`,
  };
}

export function resolveVoiceTonePreset(tone?: string): TtsVoicePreset {
  switch (tone) {
    case 'nova-expressive':
      return {
        ...NOVA_VOICE_PRESET,
        voiceName: 'en-US-AvaMultilingualNeural',
        englishVoiceName: 'en-US-AvaMultilingualNeural',
        geminiVoiceName: 'Aoede',
        geminiStyle:
          'Bright, sweet, melodic young female voice with warm expressive energy, clear articulation, and friendly conversational charm',
        voiceLabel: 'Xenosh · Meera (Expressive)',
        pitch: '+2Hz',
        rate: '+1%',
        warmEq: true,
      };
    case 'nova-calm':
      return {
        ...NOVA_VOICE_PRESET,
        voiceName: 'en-US-EmmaMultilingualNeural',
        englishVoiceName: 'en-US-EmmaMultilingualNeural',
        geminiVoiceName: 'Sulafat',
        geminiStyle:
          'Soft, tender, soothing young female voice speaking gently and peacefully with calming warmth and effortless natural flow',
        voiceLabel: 'Xenosh · Tara (Calm)',
        pitch: '+0Hz',
        rate: '-3%',
        warmEq: true,
      };
    case 'nova-studio':
    default:
      return NOVA_VOICE_PRESET;
  }
}

export function resolveEmotionalEdgeProsody(
  preset: TtsVoicePreset,
  _emotion?: string,
  _characterId?: string
): { rate: string; pitch: string } {
  return { rate: preset.rate, pitch: preset.pitch };
}

/**
 * Resolves the backup Multilingual Neural TTS preset strictly per character gender so
 * Boy always uses male voices and Girl always uses natural Multilingual female voices.
 */
export function resolveCharacterVoicePreset(
  characterId?: string,
  tone?: string,
  customVoiceName?: string
): TtsVoicePreset {
  const isExplicitMaleVoice =
    typeof customVoiceName === 'string' &&
    /(Brian|Andrew|William|Guy|Charon|Orus|Alnilam|Puck|Fenrir|Arjun|Rohan|Vikram|Aarav|Kabir|Male)/i.test(
      customVoiceName
    );
  const isExplicitFemaleVoice =
    typeof customVoiceName === 'string' &&
    /(Ava|Emma|Jenny|Aoede|Sulafat|Leda|Zephyr|Kore|Meera|Tara|Diya|Zoya|Ananya|Female)/i.test(
      customVoiceName
    );

  const isMale =
    characterId === 'jarvis-male' || (!characterId && isExplicitMaleVoice && !isExplicitFemaleVoice);

  if (isMale) {
    const maleBase: TtsVoicePreset =
      tone === 'nova-expressive'
        ? {
            ...JARVIS_MALE_VOICE_PRESET,
            voiceName: 'en-US-BrianMultilingualNeural',
            englishVoiceName: 'en-US-BrianMultilingualNeural',
            voiceLabel: 'Xenosh · Arjun (Expressive)',
            pitch: '-1Hz',
            rate: '+1%',
          }
        : tone === 'nova-calm'
        ? {
            ...JARVIS_MALE_VOICE_PRESET,
            voiceName: 'en-US-BrianMultilingualNeural',
            englishVoiceName: 'en-US-BrianMultilingualNeural',
            voiceLabel: 'Xenosh · Arjun (Calm)',
            pitch: '-4Hz',
            rate: '-3%',
          }
        : { ...JARVIS_MALE_VOICE_PRESET };

    if (customVoiceName && MALE_EDGE_NEURAL_VOICES.has(customVoiceName)) {
      maleBase.voiceName = customVoiceName;
      maleBase.englishVoiceName = customVoiceName;
    }
    return maleBase;
  }

  const femaleBase = { ...resolveVoiceTonePreset(tone) };
  if (customVoiceName && FEMALE_EDGE_NEURAL_VOICES.has(customVoiceName)) {
    femaleBase.voiceName = customVoiceName;
    femaleBase.englishVoiceName = customVoiceName;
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
 * Cleans markdown, LaTeX, code blocks, and action/PDF tags so TTS speaks smoothly and naturally.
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
 * Splits cleaned speech text into natural sentence-bounded chunks so neural TTS
 * synthesizes long responses completely without cutting off or timing out.
 */
export function splitSpeechIntoChunks(
  text: string,
  maxChunkChars = 280,
  maxTotalChars = 24000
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
 * Selects the best neural voice for the detected language.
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
 * Female (silky sweet airy clarity) backup MP3 streams when ffmpeg is available.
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

export interface GeminiTtsErrorClassification {
  isRateLimit: boolean;
  retryable: boolean;
  cooldownMs: number;
  parsedRetryMs: number;
}

/**
 * Classifies Gemini TTS errors cleanly:
 * - 429 / RESOURCE_EXHAUSTED / quota errors extract retryDelay so short resets (<= 4.5s)
 *   can wait once cleanly, while longer resets enter a cooldown window (>= 18s).
 * - 400 / 401 / 403 / 404 client/config errors do not retry.
 * - Transient network / timeout / 5xx errors allow a single short retry.
 */
export function classifyGeminiTtsError(err: unknown): GeminiTtsErrorClassification {
  const anyErr = err as { status?: number; code?: number; message?: string } | null;
  const msg =
    typeof err === 'string'
      ? err
      : String(anyErr?.message || err || '');
  const numericStatus = Number(anyErr?.status ?? anyErr?.code ?? 0);

  const isRateLimit =
    numericStatus === 429 ||
    /\b429\b|RESOURCE_EXHAUSTED|quota\s*exceeded|rate[- ]?limit/i.test(msg);

  if (isRateLimit) {
    let parsedRetryMs = 0;
    const retryInMatch = /retry\s+in\s+(\d+(?:\.\d+)?)s/i.exec(msg);
    const retryFieldMatch = /"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/i.exec(msg);
    const secStr = retryInMatch?.[1] || retryFieldMatch?.[1];
    if (secStr) {
      const secs = Number.parseFloat(secStr);
      if (Number.isFinite(secs) && secs > 0) {
        parsedRetryMs = Math.ceil(secs * 1000) + 300;
      }
    }
    const cooldownMs = Math.min(60_000, Math.max(18_000, parsedRetryMs + 1500));
    return { isRateLimit: true, retryable: false, cooldownMs, parsedRetryMs };
  }

  const isClientError =
    (numericStatus >= 400 && numericStatus < 500) ||
    /\b(400|401|403|404)\b|INVALID_ARGUMENT|PERMISSION_DENIED|UNAUTHENTICATED|API_KEY_INVALID/i.test(
      msg
    );

  if (isClientError) {
    return { isRateLimit: false, retryable: false, cooldownMs: 0, parsedRetryMs: 0 };
  }

  return { isRateLimit: false, retryable: true, cooldownMs: 0, parsedRetryMs: 0 };
}

/**
 * Ensures Gemini TTS audio is always packaged as a standard RIFF/WAVE (`audio/wav`) buffer.
 * Models like `gemini-3.8-flash-tts` already return a complete RIFF WAV header, whereas
 * `gemini-3.1-flash-tts-preview` returns raw little-endian 16-bit PCM (`audio/l16; rate=24000; channels=1`).
 */
export function ensureWavBuffer(rawBuf: Buffer, mimeType?: string): Buffer {
  if (rawBuf.length >= 12 && rawBuf.subarray(0, 4).toString('ascii') === 'RIFF') {
    return rawBuf;
  }
  const rateMatch = /rate=(\d+)/i.exec(mimeType || '');
  const chMatch = /channels=(\d+)/i.exec(mimeType || '');
  const sampleRate = Math.max(8000, Math.min(48000, Number(rateMatch?.[1] || 24000) || 24000));
  const channels = Math.max(1, Math.min(2, Number(chMatch?.[1] || 1) || 1));
  const bitsPerSample = 16;
  const byteRate = sampleRate * channels * (bitsPerSample / 8);
  const blockAlign = channels * (bitsPerSample / 8);

  const header = Buffer.alloc(44);
  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(36 + rawBuf.length, 4);
  header.write('WAVE', 8, 'ascii');
  header.write('fmt ', 12, 'ascii');
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); // PCM linear quantization
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write('data', 36, 'ascii');
  header.writeUInt32LE(rawBuf.length, 40);

  return Buffer.concat([header, rawBuf]);
}

function extractWavPcmInfo(buf: Buffer): {
  sampleRate: number;
  channels: number;
  bitsPerSample: number;
  pcm: Buffer;
} | null {
  if (buf.length < 44) return null;
  if (buf.subarray(0, 4).toString('ascii') !== 'RIFF' || buf.subarray(8, 12).toString('ascii') !== 'WAVE') {
    return null;
  }

  let sampleRate = 24000;
  let channels = 1;
  let bitsPerSample = 16;
  let pcm: Buffer | null = null;
  let offset = 12;

  while (offset + 8 <= buf.length) {
    const chunkId = buf.subarray(offset, offset + 4).toString('ascii');
    const chunkSize = buf.readUInt32LE(offset + 4);
    const dataStart = offset + 8;
    const dataEnd = Math.min(buf.length, dataStart + chunkSize);

    if (chunkId === 'fmt ' && chunkSize >= 16 && dataStart + 16 <= buf.length) {
      channels = buf.readUInt16LE(dataStart + 2) || 1;
      sampleRate = buf.readUInt32LE(dataStart + 4) || 24000;
      bitsPerSample = buf.readUInt16LE(dataStart + 14) || 16;
    } else if (chunkId === 'data') {
      pcm = buf.subarray(dataStart, dataEnd);
      break;
    }

    offset = dataStart + chunkSize + (chunkSize % 2);
  }

  if (!pcm || pcm.length === 0) return null;
  return { sampleRate, channels, bitsPerSample, pcm };
}

/**
 * Merges multiple RIFF/WAVE audio buffers into a single valid WAV buffer so
 * multi-chunk Gemini Studio TTS responses play seamlessly with zero clipping.
 */
export function concatWavBuffers(buffers: Buffer[]): Buffer {
  const valid = buffers.filter((b) => b && b.length > 44);
  if (valid.length === 0) return Buffer.alloc(0);
  if (valid.length === 1) return valid[0];

  const firstInfo = extractWavPcmInfo(valid[0]);
  if (!firstInfo) return valid[0];

  const pcmParts: Buffer[] = [firstInfo.pcm];
  for (let i = 1; i < valid.length; i++) {
    const info = extractWavPcmInfo(valid[i]);
    if (
      info &&
      info.sampleRate === firstInfo.sampleRate &&
      info.channels === firstInfo.channels &&
      info.bitsPerSample === firstInfo.bitsPerSample
    ) {
      pcmParts.push(info.pcm);
    }
  }

  const combinedPcm = Buffer.concat(pcmParts);
  const byteRate = firstInfo.sampleRate * firstInfo.channels * (firstInfo.bitsPerSample / 8);
  const blockAlign = firstInfo.channels * (firstInfo.bitsPerSample / 8);

  const header = Buffer.alloc(44);
  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(36 + combinedPcm.length, 4);
  header.write('WAVE', 8, 'ascii');
  header.write('fmt ', 12, 'ascii');
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(firstInfo.channels, 22);
  header.writeUInt32LE(firstInfo.sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(firstInfo.bitsPerSample, 34);
  header.write('data', 36, 'ascii');
  header.writeUInt32LE(combinedPcm.length, 40);

  return Buffer.concat([header, combinedPcm]);
}



