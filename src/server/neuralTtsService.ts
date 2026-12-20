import { GoogleGenAI } from '@google/genai';

export type NovaVoiceId =
  | 'gemini-kore'
  | 'gemini-zephyr'
  | 'gemini-aoede'
  | 'gemini-leda'
  | 'gemini-callirrhoe'
  | 'gemini-despina'
  | 'gemini-sulafat'
  | 'gemini-laomedeia'
  | 'gemini-puck'
  | 'gemini-charon'
  | 'gemini-fenrir'
  | 'gemini-orus';

export interface NovaVoicePreset {
  voiceId: NovaVoiceId;
  uri: `nova:${NovaVoiceId}`;
  name: string;
  label: string;
  gender: 'female' | 'male';
  engine: 'gemini-tts';
  engineVoice: string;
  accent: string;
  tag: string;
  isHindiFriendly: boolean;
  recommended?: boolean;
  styleHint: string;
}

export const NOVA_VOICE_PRESETS: ReadonlyArray<NovaVoicePreset> = [
  // Girl Voices — Google AI Studio Gemini TTS
  {
    voiceId: 'gemini-kore',
    uri: 'nova:gemini-kore',
    name: 'Zoya',
    label: 'Zoya · Warm & Clear',
    gender: 'female',
    engine: 'gemini-tts',
    engineVoice: 'Kore',
    accent: 'Hindi / Hinglish',
    tag: 'Default · Warm',
    isHindiFriendly: true,
    recommended: true,
    styleHint: 'Warm, clear, natural conversational voice',
  },
  {
    voiceId: 'gemini-zephyr',
    uri: 'nova:gemini-zephyr',
    name: 'Diya',
    label: 'Diya · Bright & Sweet',
    gender: 'female',
    engine: 'gemini-tts',
    engineVoice: 'Zephyr',
    accent: 'Hindi / Hinglish',
    tag: 'Bright & Sweet',
    isHindiFriendly: true,
    styleHint: 'Bright, cheerful, friendly voice',
  },
  {
    voiceId: 'gemini-aoede',
    uri: 'nova:gemini-aoede',
    name: 'Aanya',
    label: 'Aanya · Breezy & Melodic',
    gender: 'female',
    engine: 'gemini-tts',
    engineVoice: 'Aoede',
    accent: 'Hindi / Hinglish',
    tag: 'Breezy Sweet',
    isHindiFriendly: true,
    styleHint: 'Breezy, melodic, charming voice',
  },
  {
    voiceId: 'gemini-leda',
    uri: 'nova:gemini-leda',
    name: 'Kiara',
    label: 'Kiara · Youthful & Cute',
    gender: 'female',
    engine: 'gemini-tts',
    engineVoice: 'Leda',
    accent: 'Hindi / Hinglish',
    tag: 'Youthful Cute',
    isHindiFriendly: true,
    styleHint: 'Youthful, playful, gentle voice',
  },
  {
    voiceId: 'gemini-callirrhoe',
    uri: 'nova:gemini-callirrhoe',
    name: 'Riya',
    label: 'Riya · Easy & Natural',
    gender: 'female',
    engine: 'gemini-tts',
    engineVoice: 'Callirrhoe',
    accent: 'Hindi / Hinglish',
    tag: 'Natural Easy',
    isHindiFriendly: true,
    styleHint: 'Relaxed, effortless, natural voice',
  },
  {
    voiceId: 'gemini-despina',
    uri: 'nova:gemini-despina',
    name: 'Tara',
    label: 'Tara · Smooth & Soft',
    gender: 'female',
    engine: 'gemini-tts',
    engineVoice: 'Despina',
    accent: 'Hindi / Hinglish',
    tag: 'Smooth Soft',
    isHindiFriendly: true,
    styleHint: 'Smooth, silky, soothing voice',
  },
  {
    voiceId: 'gemini-sulafat',
    uri: 'nova:gemini-sulafat',
    name: 'Anaya',
    label: 'Anaya · Caring & Warm',
    gender: 'female',
    engine: 'gemini-tts',
    engineVoice: 'Sulafat',
    accent: 'Hindi / Hinglish',
    tag: 'Caring Warm',
    isHindiFriendly: true,
    styleHint: 'Warm, empathetic, caring voice',
  },
  {
    voiceId: 'gemini-laomedeia',
    uri: 'nova:gemini-laomedeia',
    name: 'Naina',
    label: 'Naina · Upbeat & Lively',
    gender: 'female',
    engine: 'gemini-tts',
    engineVoice: 'Laomedeia',
    accent: 'Hindi / Hinglish',
    tag: 'Upbeat Lively',
    isHindiFriendly: true,
    styleHint: 'Upbeat, lively, enthusiastic voice',
  },

  // Boy Voices — Google AI Studio Gemini TTS
  {
    voiceId: 'gemini-puck',
    uri: 'nova:gemini-puck',
    name: 'Arjun',
    label: 'Arjun · Friendly & Bright',
    gender: 'male',
    engine: 'gemini-tts',
    engineVoice: 'Puck',
    accent: 'Hindi / Hinglish',
    tag: 'Default · Bright',
    isHindiFriendly: true,
    recommended: true,
    styleHint: 'Friendly, energetic, upbeat voice',
  },
  {
    voiceId: 'gemini-charon',
    uri: 'nova:gemini-charon',
    name: 'Kabir',
    label: 'Kabir · Deep & Calm',
    gender: 'male',
    engine: 'gemini-tts',
    engineVoice: 'Charon',
    accent: 'Hindi / Hinglish',
    tag: 'Deep & Calm',
    isHindiFriendly: true,
    styleHint: 'Deep, calm, reassuring voice',
  },
  {
    voiceId: 'gemini-fenrir',
    uri: 'nova:gemini-fenrir',
    name: 'Rohan',
    label: 'Rohan · Bold & Energetic',
    gender: 'male',
    engine: 'gemini-tts',
    engineVoice: 'Fenrir',
    accent: 'Hindi / Hinglish',
    tag: 'Bold Energy',
    isHindiFriendly: true,
    styleHint: 'Bold, expressive, lively voice',
  },
  {
    voiceId: 'gemini-orus',
    uri: 'nova:gemini-orus',
    name: 'Vikram',
    label: 'Vikram · Steady & Clear',
    gender: 'male',
    engine: 'gemini-tts',
    engineVoice: 'Orus',
    accent: 'Hindi / Hinglish',
    tag: 'Steady Clear',
    isHindiFriendly: true,
    styleHint: 'Steady, firm, articulate voice',
  },
];

// Active Google AI Studio Gemini TTS model priority chain (separate quota pools).
// Each model returns pure 24kHz mono 16-bit audio for the exact same AI Studio voice IDs.
const GEMINI_TTS_MODELS = [
  'gemini-3.8-flash-tts',
  'gemini-2.5-flash-preview-tts',
  'gemini-3.1-flash-tts-preview',
  'gemini-3.8-flash-lite-tts',
] as const;

type GeminiTtsModel = (typeof GEMINI_TTS_MODELS)[number];

const modelCooldownUntil = new Map<GeminiTtsModel, number>();

// Dedicated v1beta audio client (SDK 3.x defaults to v1 where TTS models return 404).
let cachedAudioAi: GoogleGenAI | null = null;
let cachedAudioKey = '';

function getAudioAiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim() || '';
  if (!apiKey) return null;
  if (!cachedAudioAi || cachedAudioKey !== apiKey) {
    cachedAudioKey = apiKey;
    modelCooldownUntil.clear();
    cachedAudioAi = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return cachedAudioAi;
}

export function clearTtsModelCooldowns(): void {
  modelCooldownUntil.clear();
}

export function resolveNovaVoicePreset(
  requestedUri?: string | null,
  gender: 'female' | 'male' = 'female'
): NovaVoicePreset {
  const clean = typeof requestedUri === 'string' ? requestedUri.trim().toLowerCase() : '';
  const matchId = /^nova:([a-z0-9-]+)$/.exec(clean)?.[1] || clean;
  const exact = NOVA_VOICE_PRESETS.find((v) => v.voiceId === matchId);
  if (exact) return exact;
  return gender === 'male'
    ? NOVA_VOICE_PRESETS.find((v) => v.voiceId === 'gemini-puck')!
    : NOVA_VOICE_PRESETS.find((v) => v.voiceId === 'gemini-kore')!;
}

export function getNovaVoiceCatalog() {
  return {
    girl: NOVA_VOICE_PRESETS.filter((v) => v.gender === 'female'),
    boy: NOVA_VOICE_PRESETS.filter((v) => v.gender === 'male'),
    recommendedGirlVoiceId: 'gemini-kore' as NovaVoiceId,
    recommendedBoyVoiceId: 'gemini-puck' as NovaVoiceId,
  };
}

function buildStyleDescription(voiceTone?: string): string | null {
  if (voiceTone === 'nova-expressive') {
    return 'Expressive, warm, and naturally conversational';
  }
  if (voiceTone === 'nova-calm') {
    return 'Soft, gentle, and calm';
  }
  // Default Natural mode: send NO speech_metadata so AI Studio returns the 100% pure native voice timbre.
  return null;
}

function parseRetryCooldownMs(message: string): number {
  // Handle Google's "Please retry in 17h46m9s" or "Please retry in 33s" hints
  const full = /retry in\s*(?:(\d+)h)?\s*(?:(\d+)m)?\s*(?:(\d+(?:\.\d+)?)s)?/i.exec(message);
  if (full && (full[1] || full[2] || full[3])) {
    const h = Number(full[1] || 0);
    const m = Number(full[2] || 0);
    const s = Number(full[3] || 0);
    const totalMs = (h * 3600 + m * 60 + s) * 1000;
    if (totalMs > 0) return Math.min(totalMs, 6 * 3600 * 1000);
  }
  if (/per day|daily/i.test(message)) {
    return 30 * 60 * 1000;
  }
  return 45 * 1000;
}

function isWavBuffer(buf: Buffer): boolean {
  return (
    buf.length > 44 &&
    buf.toString('ascii', 0, 4) === 'RIFF' &&
    buf.toString('ascii', 8, 12) === 'WAVE'
  );
}

/**
 * Ensures any Gemini TTS audio output is a valid 24kHz mono 16-bit RIFF WAV buffer.
 * - gemini-3.8-flash-tts returns complete RIFF WAV directly.
 * - gemini-2.5-flash-preview-tts & gemini-3.1-flash-tts-preview return raw L16 PCM (24kHz mono 16-bit LE).
 */
export function ensureWavBuffer(raw: Buffer, mimeType?: string): Buffer {
  if (isWavBuffer(raw)) return raw;

  let sampleRate = 24000;
  const rateMatch = /rate=(\d{4,6})/i.exec(mimeType || '');
  if (rateMatch) {
    const parsed = Number(rateMatch[1]);
    if (parsed >= 8000 && parsed <= 48000) sampleRate = parsed;
  }

  // Ensure even byte count for 16-bit PCM samples
  const pcm = raw.length % 2 === 0 ? raw : raw.subarray(0, raw.length - 1);
  const channels = 1;
  const bitsPerSample = 16;
  const byteRate = sampleRate * channels * (bitsPerSample / 8);
  const blockAlign = channels * (bitsPerSample / 8);

  const header = Buffer.alloc(44);
  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write('WAVE', 8, 'ascii');
  header.write('fmt ', 12, 'ascii');
  header.writeUInt32LE(16, 16); // PCM chunk size
  header.writeUInt16LE(1, 20); // PCM format
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write('data', 36, 'ascii');
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

/**
 * Merges multiple 24kHz mono 16-bit RIFF WAV buffers cleanly by stripping duplicate
 * 44-byte headers from chunks 2..N and updating RIFF/data byte lengths.
 */
export function mergeWavBuffers(buffers: Buffer[]): Buffer {
  if (buffers.length === 0) return Buffer.alloc(0);
  if (buffers.length === 1) return buffers[0];

  if (!buffers.every(isWavBuffer)) {
    return Buffer.concat(buffers);
  }

  const header = Buffer.from(buffers[0].subarray(0, 44));
  const pcmParts = buffers.map((b) => b.subarray(44));
  const totalPcmLen = pcmParts.reduce((acc, p) => acc + p.length, 0);
  header.writeUInt32LE(36 + totalPcmLen, 4);
  header.writeUInt32LE(totalPcmLen, 40);
  return Buffer.concat([header, ...pcmParts]);
}

export async function synthesizeNovaSpeech(params: {
  text: string;
  preset: NovaVoicePreset;
  speed?: number;
  voiceTone?: string;
}): Promise<
  | {
      ok: true;
      audio: Buffer;
      format: 'audio/wav';
      provider: 'gemini-tts';
      model: GeminiTtsModel;
      engineVoice: string;
      displayLabel: string;
    }
  | { ok: false; code: 'rate_limited' | 'timeout' | 'tts_error'; message: string }
> {
  const { text, preset, voiceTone } = params;
  const audioAi = getAudioAiClient();
  if (!audioAi) {
    return {
      ok: false,
      code: 'tts_error',
      message: 'GEMINI_API_KEY not configured for AI Studio TTS.',
    };
  }

  const styleDesc = buildStyleDescription(voiceTone);
  const now = Date.now();
  let sawRateLimit = false;
  let sawTimeout = false;
  let lastError = 'AI Studio voice temporarily unavailable.';

  for (const model of GEMINI_TTS_MODELS) {
    const blockedUntil = modelCooldownUntil.get(model) || 0;
    if (blockedUntil > now) {
      sawRateLimit = true;
      continue;
    }

    try {
      const interaction = await audioAi.interactions.create(
        {
          model,
          input: [
            {
              type: 'text',
              text,
              ...(styleDesc
                ? {
                    annotations: [
                      {
                        type: 'speech_metadata' as const,
                        style: styleDesc,
                      },
                    ],
                  }
                : {}),
            },
          ],
          response_format: { type: 'audio' },
          generation_config: {
            speech_config: [
              {
                language: 'hi-IN',
                voice: preset.engineVoice,
              },
            ],
          },
          store: false,
        },
        {
          timeout_ms: 8500,
          retries: { strategy: 'none' },
        }
      );

      const audioData = interaction.output_audio?.data;
      if (!audioData) {
        lastError = `${model} returned empty audio.`;
        continue;
      }
      const rawBuf = Buffer.from(audioData, 'base64');
      if (rawBuf.length < 256) {
        lastError = `${model} returned audio that was too short.`;
        continue;
      }

      const wavBuf = ensureWavBuffer(rawBuf, interaction.output_audio?.mime_type);
      return {
        ok: true,
        audio: wavBuf,
        format: 'audio/wav',
        provider: 'gemini-tts',
        model,
        engineVoice: preset.engineVoice,
        displayLabel: preset.name,
      };
    } catch (err: any) {
      const status = Number(err?.status || err?.statusCode || 0);
      const msg = String(err?.message || 'AI Studio voice busy');
      const isRateLimit = status === 429 || /\b429\b|rate.?limit|quota|exhausted/i.test(msg);
      const isTimeout = /timeout|abort/i.test(String(err?.name || '') + ' ' + msg);
      if (isRateLimit) {
        sawRateLimit = true;
        modelCooldownUntil.set(model, Date.now() + parseRetryCooldownMs(msg));
        lastError = 'Gemini AI Studio voice rate limit reached briefly.';
        continue;
      }
      if (isTimeout) {
        sawTimeout = true;
        lastError = 'Gemini AI Studio voice request timed out.';
        continue;
      }
      if (status === 404 || status === 400) {
        // Skip unsupported model briefly and try next Gemini TTS model
        modelCooldownUntil.set(model, Date.now() + 10 * 60 * 1000);
      }
      lastError = msg;
    }
  }

  return {
    ok: false,
    code: sawRateLimit ? 'rate_limited' : sawTimeout ? 'timeout' : 'tts_error',
    message: lastError,
  };
}
