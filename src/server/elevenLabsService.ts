import { scrubSecretsFromText } from './providers/providerKeyStore.ts';
import type { SpeechEmotion } from './ttsHelper.ts';

export type ElevenLabsModelId =
  | 'eleven_multilingual_v2'
  | 'eleven_v3'
  | 'eleven_flash_v2_5';

export interface ElevenLabsModelMeta {
  id: ElevenLabsModelId;
  label: string;
  tag: string;
  description: string;
}

export interface ElevenLabsVoiceSettings {
  stability: number;
  similarity_boost: number;
  style?: number;
  use_speaker_boost?: boolean;
  speed?: number;
}

export interface NovaVoicePreset {
  voiceId: string;
  uri: `el:${string}`;
  name: string;
  label: string;
  gender: 'female' | 'male';
  engine: 'elevenlabs';
  engineVoice: string;
  accent: string;
  tag: string;
  description?: string;
  previewUrl?: string;
  category?: string;
  isCustom?: boolean;
  isHindiFriendly: boolean;
  recommended?: boolean;
  styleHint: string;
}

export const ELEVENLABS_API_BASE = 'https://api.elevenlabs.io/v1';
export const ELEVENLABS_OUTPUT_FORMAT = 'mp3_44100_128';
export const DEFAULT_ELEVENLABS_MODEL: ElevenLabsModelId = 'eleven_multilingual_v2';
export const DEFAULT_GIRL_ELEVENLABS_ID = 'cgSgspJ2msm6clMCkdW9'; // Jessica
export const DEFAULT_BOY_ELEVENLABS_ID = 'TX3LPaxmHKxFdv7VOQHJ'; // Liam

export const ELEVENLABS_VOICE_MODELS: ReadonlyArray<ElevenLabsModelMeta> = [
  {
    id: 'eleven_multilingual_v2',
    label: 'Studio Natural',
    tag: 'Web Parity',
    description: 'Exact ElevenLabs web player warmth & clarity for Hindi, Hinglish & English.',
  },
  {
    id: 'eleven_v3',
    label: 'Expressive v3',
    tag: 'Emotion',
    description: 'Most expressive intonation & natural Hinglish code-switching.',
  },
  {
    id: 'eleven_flash_v2_5',
    label: 'Fast Flash',
    tag: 'Low Latency',
    description: 'Ultra-fast response (~75ms) with lower ElevenLabs credit usage.',
  },
];

// Verified official ElevenLabs premade voice IDs (fallback catalog before live account sync).
export const ELEVENLABS_CURATED_VOICES: ReadonlyArray<NovaVoicePreset> = [
  // Girl Voices
  {
    voiceId: 'cgSgspJ2msm6clMCkdW9',
    uri: 'el:cgSgspJ2msm6clMCkdW9',
    name: 'Jessica',
    label: 'Jessica · Playful & Warm',
    gender: 'female',
    engine: 'elevenlabs',
    engineVoice: 'cgSgspJ2msm6clMCkdW9',
    accent: 'Hindi / Multilingual',
    tag: 'Default · Warm',
    isHindiFriendly: true,
    recommended: true,
    styleHint: 'Playful, bright, expressive conversational voice',
  },
  {
    voiceId: 'EXAVITQu4vr4xnSDxMaL',
    uri: 'el:EXAVITQu4vr4xnSDxMaL',
    name: 'Sarah',
    label: 'Sarah · Soft & Clear',
    gender: 'female',
    engine: 'elevenlabs',
    engineVoice: 'EXAVITQu4vr4xnSDxMaL',
    accent: 'Hindi / Multilingual',
    tag: 'Soft & Clear',
    isHindiFriendly: true,
    styleHint: 'Calm, confident, natural assistant voice',
  },
  {
    voiceId: 'FGY2WhTYpPnrIDTdsKH5',
    uri: 'el:FGY2WhTYpPnrIDTdsKH5',
    name: 'Laura',
    label: 'Laura · Upbeat & Sweet',
    gender: 'female',
    engine: 'elevenlabs',
    engineVoice: 'FGY2WhTYpPnrIDTdsKH5',
    accent: 'Hindi / Multilingual',
    tag: 'Upbeat Sweet',
    isHindiFriendly: true,
    styleHint: 'Friendly, sunny, youthful conversational voice',
  },
  {
    voiceId: 'Xb7hH8MSUJpSbSDYk0k2',
    uri: 'el:Xb7hH8MSUJpSbSDYk0k2',
    name: 'Alice',
    label: 'Alice · Crisp & Polished',
    gender: 'female',
    engine: 'elevenlabs',
    engineVoice: 'Xb7hH8MSUJpSbSDYk0k2',
    accent: 'Hindi / Multilingual',
    tag: 'Crisp Clear',
    isHindiFriendly: true,
    styleHint: 'Confident, articulate, studio-clear voice',
  },
  {
    voiceId: 'XrExE9yKIg1WjnnlVkGX',
    uri: 'el:XrExE9yKIg1WjnnlVkGX',
    name: 'Matilda',
    label: 'Matilda · Friendly & Calm',
    gender: 'female',
    engine: 'elevenlabs',
    engineVoice: 'XrExE9yKIg1WjnnlVkGX',
    accent: 'Hindi / Multilingual',
    tag: 'Friendly Calm',
    isHindiFriendly: true,
    styleHint: 'Warm, reassuring, pleasant voice',
  },

  // Boy Voices
  {
    voiceId: 'TX3LPaxmHKxFdv7VOQHJ',
    uri: 'el:TX3LPaxmHKxFdv7VOQHJ',
    name: 'Liam',
    label: 'Liam · Natural & Bright',
    gender: 'male',
    engine: 'elevenlabs',
    engineVoice: 'TX3LPaxmHKxFdv7VOQHJ',
    accent: 'Hindi / Multilingual',
    tag: 'Default · Natural',
    isHindiFriendly: true,
    recommended: true,
    styleHint: 'Energetic, natural young male voice',
  },
  {
    voiceId: 'pNInz6obpgDQGcFmaJgB',
    uri: 'el:pNInz6obpgDQGcFmaJgB',
    name: 'Adam',
    label: 'Adam · Deep & Smooth',
    gender: 'male',
    engine: 'elevenlabs',
    engineVoice: 'pNInz6obpgDQGcFmaJgB',
    accent: 'Hindi / Multilingual',
    tag: 'Deep Smooth',
    isHindiFriendly: true,
    styleHint: 'Deep, grounded, crisp male voice',
  },
  {
    voiceId: 'JBFqnCBsd6RMkjVDRZzb',
    uri: 'el:JBFqnCBsd6RMkjVDRZzb',
    name: 'George',
    label: 'George · Warm Storyteller',
    gender: 'male',
    engine: 'elevenlabs',
    engineVoice: 'JBFqnCBsd6RMkjVDRZzb',
    accent: 'Hindi / Multilingual',
    tag: 'Warm Classic',
    isHindiFriendly: true,
    styleHint: 'Warm, reassuring, expressive voice',
  },
  {
    voiceId: 'nPczCjzI2devNBz1zQrb',
    uri: 'el:nPczCjzI2devNBz1zQrb',
    name: 'Brian',
    label: 'Brian · Rich & Resonant',
    gender: 'male',
    engine: 'elevenlabs',
    engineVoice: 'nPczCjzI2devNBz1zQrb',
    accent: 'Hindi / Multilingual',
    tag: 'Rich Calm',
    isHindiFriendly: true,
    styleHint: 'Deep, soothing, trustworthy male voice',
  },
  {
    voiceId: 'cjVigY5qzO86Huf0OWal',
    uri: 'el:cjVigY5qzO86Huf0OWal',
    name: 'Eric',
    label: 'Eric · Friendly & Smooth',
    gender: 'male',
    engine: 'elevenlabs',
    engineVoice: 'cjVigY5qzO86Huf0OWal',
    accent: 'Hindi / Multilingual',
    tag: 'Smooth Friendly',
    isHindiFriendly: true,
    styleHint: 'Easygoing, approachable, studio male voice',
  },
  {
    voiceId: 'bIHbv24MWmeRgasZH58o',
    uri: 'el:bIHbv24MWmeRgasZH58o',
    name: 'Will',
    label: 'Will · Casual & Friendly',
    gender: 'male',
    engine: 'elevenlabs',
    engineVoice: 'bIHbv24MWmeRgasZH58o',
    accent: 'Hindi / Multilingual',
    tag: 'Casual Friendly',
    isHindiFriendly: true,
    styleHint: 'Relaxed, friendly, upbeat male voice',
  },
  {
    voiceId: 'IKne3meq5aSn9XLyUdCD',
    uri: 'el:IKne3meq5aSn9XLyUdCD',
    name: 'Charlie',
    label: 'Charlie · Conversational',
    gender: 'male',
    engine: 'elevenlabs',
    engineVoice: 'IKne3meq5aSn9XLyUdCD',
    accent: 'Hindi / Multilingual',
    tag: 'Conversational',
    isHindiFriendly: true,
    styleHint: 'Natural, conversational, lively male voice',
  },
];

const VOICE_ID_REGEX = /^[A-Za-z0-9]{10,40}$/;

const LIVE_VOICES_CACHE_TTL_MS = 5 * 60 * 1000;
let liveVoicesCache: {
  keyHash: string;
  fetchedAt: number;
  voices: NovaVoicePreset[];
} | null = null;

export function getElevenLabsApiKey(): string {
  return (process.env.ELEVENLABS_API_KEY || '').trim();
}

export function hasElevenLabsKey(): boolean {
  return getElevenLabsApiKey().length >= 8;
}

export function validateElevenLabsVoiceId(raw?: string | null): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  const stripped = /^el:([A-Za-z0-9]+)$/i.exec(trimmed)?.[1] || trimmed;
  if (!VOICE_ID_REGEX.test(stripped)) return null;
  return stripped;
}

export function resolveElevenLabsModel(raw?: string | null): ElevenLabsModelId {
  const clean = typeof raw === 'string' ? raw.trim() : '';
  if (
    clean === 'eleven_multilingual_v2' ||
    clean === 'eleven_v3' ||
    clean === 'eleven_flash_v2_5'
  ) {
    return clean;
  }
  const envModel = (process.env.ELEVENLABS_MODEL_ID || '').trim();
  if (
    envModel === 'eleven_multilingual_v2' ||
    envModel === 'eleven_v3' ||
    envModel === 'eleven_flash_v2_5'
  ) {
    return envModel;
  }
  return DEFAULT_ELEVENLABS_MODEL;
}

export function getElevenLabsVoiceModels(): ReadonlyArray<ElevenLabsModelMeta> {
  return ELEVENLABS_VOICE_MODELS;
}

function clampUnit(n: number, min = 0, max = 1): number {
  return Math.round(Math.max(min, Math.min(max, n)) * 100) / 100;
}

/**
 * Dynamic emotion-adaptive ElevenLabs voice_settings so every message speaks with authentic
 * human feeling, pitch inflection, warmth, and pacing matching its mood/context.
 */
export function buildElevenLabsVoiceSettings(
  voiceTone?: string,
  emotion: SpeechEmotion = 'neutral',
  modelId?: string
): ElevenLabsVoiceSettings {
  const presets: Record<SpeechEmotion, { stability: number; similarity: number; style: number; speed: number }> = {
    excited: { stability: 0.28, similarity: 0.78, style: 0.56, speed: 1.04 },
    playful: { stability: 0.26, similarity: 0.76, style: 0.52, speed: 1.03 },
    warm: { stability: 0.34, similarity: 0.79, style: 0.42, speed: 0.99 },
    curious: { stability: 0.32, similarity: 0.78, style: 0.38, speed: 1.01 },
    empathetic: { stability: 0.52, similarity: 0.80, style: 0.34, speed: 0.93 },
    calm: { stability: 0.54, similarity: 0.79, style: 0.32, speed: 0.94 },
    urgent: { stability: 0.60, similarity: 0.82, style: 0.24, speed: 1.02 },
    neutral: { stability: 0.38, similarity: 0.79, style: 0.28, speed: 1.0 },
  };
  const base = presets[emotion] || presets.neutral;

  let stability = base.stability;
  let style = base.style;
  let speed = base.speed;

  if (voiceTone === 'nova-expressive') {
    stability = clampUnit(stability - 0.10, 0.18, 0.75);
    style = clampUnit(style + 0.20, 0.15, 0.85);
  } else if (voiceTone === 'nova-calm') {
    stability = clampUnit(stability + 0.14, 0.32, 0.85);
    style = clampUnit(style - 0.14, 0.08, 0.55);
    speed = clampUnit(speed - 0.03, 0.88, 1.06);
  }

  // eleven_v3 only accepts discrete stability buckets (0.0 Creative / 0.5 Natural / 1.0 Robust)
  // and does not take arbitrary style exaggeration values.
  if (modelId === 'eleven_v3') {
    const v3Stability =
      emotion === 'urgent'
        ? 1.0
        : voiceTone === 'nova-expressive' ||
            emotion === 'excited' ||
            emotion === 'playful' ||
            emotion === 'warm'
          ? 0.0
          : 0.5;
    return {
      stability: v3Stability,
      similarity_boost: base.similarity,
      use_speaker_boost: true,
    };
  }

  return {
    stability,
    similarity_boost: base.similarity,
    style,
    use_speaker_boost: true,
    speed: clampUnit(speed, 0.88, 1.12),
  };
}

export function clearElevenLabsCache(): void {
  liveVoicesCache = null;
}

function keyFingerprint(key: string): string {
  return key ? `${key.length}:${key.slice(-6)}` : '';
}

function inferGenderFromVoice(raw: {
  name?: string;
  labels?: Record<string, string>;
}): 'female' | 'male' {
  const genderLabel = String(raw.labels?.gender || '').toLowerCase();
  if (genderLabel.includes('female') || genderLabel.includes('woman') || genderLabel.includes('girl')) {
    return 'female';
  }
  if (genderLabel.includes('male') || genderLabel.includes('man') || genderLabel.includes('boy')) {
    return 'male';
  }
  const n = String(raw.name || '').toLowerCase();
  if (/\b(akshita|zoya|diya|aanya|kiara|riya|tara|anaya|naina|jessica|sarah|laura|alice|matilda|priya|pooja|neha|meera|shreya|swara|kavya|maya)\b/.test(n)) {
    return 'female';
  }
  return 'male';
}

function formatTagFromLabels(raw: {
  category?: string;
  labels?: Record<string, string>;
  accent?: string;
}): string {
  const cat = String(raw.category || '').toLowerCase();
  if (cat === 'cloned' || cat === 'generated' || cat === 'professional') {
    return raw.labels?.accent ? raw.labels.accent : 'Your Voice';
  }
  const desc = raw.labels?.description || raw.labels?.use_case || raw.labels?.age || '';
  if (desc) {
    return desc.replace(/[_-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()).slice(0, 22);
  }
  return raw.accent || 'Multilingual';
}

export function resolveElevenLabsVoicePreset(
  requestedUri?: string | null,
  gender: 'female' | 'male' = 'female',
  requestedLabel?: string | null
): NovaVoicePreset {
  const validId = validateElevenLabsVoiceId(requestedUri);
  if (validId) {
    const liveMatch = liveVoicesCache?.voices.find((v) => v.voiceId === validId);
    if (liveMatch) return liveMatch;
    const curatedMatch = ELEVENLABS_CURATED_VOICES.find((v) => v.voiceId === validId);
    if (curatedMatch) return curatedMatch;
    // Allow any valid ElevenLabs Voice Library / custom voice ID directly!
    const safeName =
      typeof requestedLabel === 'string' && requestedLabel.trim()
        ? requestedLabel.trim().replace(/[^\w\s-]/g, '').slice(0, 28) || 'Custom'
        : gender === 'male'
          ? 'Custom Voice'
          : 'Custom Voice';
    return {
      voiceId: validId,
      uri: `el:${validId}`,
      name: safeName,
      label: safeName,
      gender,
      engine: 'elevenlabs',
      engineVoice: validId,
      accent: 'ElevenLabs Account',
      tag: 'Account Voice',
      isCustom: true,
      isHindiFriendly: true,
      styleHint: 'Direct ElevenLabs account voice',
    };
  }
  const fallbackId = gender === 'male' ? DEFAULT_BOY_ELEVENLABS_ID : DEFAULT_GIRL_ELEVENLABS_ID;
  return ELEVENLABS_CURATED_VOICES.find((v) => v.voiceId === fallbackId)!;
}

export async function fetchElevenLabsAccountVoices(options?: {
  forceRefresh?: boolean;
}): Promise<{
  girl: NovaVoicePreset[];
  boy: NovaVoicePreset[];
  recommendedGirlVoiceId: string;
  recommendedBoyVoiceId: string;
  configured: boolean;
  liveSynced: boolean;
  error?: string;
}> {
  const apiKey = getElevenLabsApiKey();
  const curatedGirl = ELEVENLABS_CURATED_VOICES.filter((v) => v.gender === 'female');
  const curatedBoy = ELEVENLABS_CURATED_VOICES.filter((v) => v.gender === 'male');

  if (!apiKey) {
    return {
      girl: curatedGirl,
      boy: curatedBoy,
      recommendedGirlVoiceId: DEFAULT_GIRL_ELEVENLABS_ID,
      recommendedBoyVoiceId: DEFAULT_BOY_ELEVENLABS_ID,
      configured: false,
      liveSynced: false,
    };
  }

  const fp = keyFingerprint(apiKey);
  if (
    !options?.forceRefresh &&
    liveVoicesCache &&
    liveVoicesCache.keyHash === fp &&
    Date.now() - liveVoicesCache.fetchedAt < LIVE_VOICES_CACHE_TTL_MS
  ) {
    const girl = liveVoicesCache.voices.filter((v) => v.gender === 'female');
    const boy = liveVoicesCache.voices.filter((v) => v.gender === 'male');
    return {
      girl: girl.length > 0 ? girl : curatedGirl,
      boy: boy.length > 0 ? boy : curatedBoy,
      recommendedGirlVoiceId: girl[0]?.voiceId || DEFAULT_GIRL_ELEVENLABS_ID,
      recommendedBoyVoiceId: boy[0]?.voiceId || DEFAULT_BOY_ELEVENLABS_ID,
      configured: true,
      liveSynced: true,
    };
  }

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 9000);
  try {
    const res = await fetch(`${ELEVENLABS_API_BASE}/voices`, {
      method: 'GET',
      headers: {
        'xi-api-key': apiKey,
        Accept: 'application/json',
      },
      signal: ctrl.signal,
    });

    if (!res.ok) {
      const errMsg =
        res.status === 401
          ? 'Invalid ELEVENLABS_API_KEY. Please verify your key in Settings > Secrets.'
          : `Could not sync ElevenLabs voices (HTTP ${res.status}).`;
      return {
        girl: curatedGirl,
        boy: curatedBoy,
        recommendedGirlVoiceId: DEFAULT_GIRL_ELEVENLABS_ID,
        recommendedBoyVoiceId: DEFAULT_BOY_ELEVENLABS_ID,
        configured: true,
        liveSynced: false,
        error: errMsg,
      };
    }

    const payload = (await res.json()) as {
      voices?: Array<{
        voice_id?: string;
        name?: string;
        category?: string;
        description?: string;
        preview_url?: string;
        labels?: Record<string, string>;
      }>;
    };

    const rawList = Array.isArray(payload?.voices) ? payload.voices : [];
    const mapped: NovaVoicePreset[] = [];

    for (const v of rawList) {
      const vid = validateElevenLabsVoiceId(v?.voice_id);
      if (!vid) continue;
      const rawName = String(v?.name || 'Voice').trim();
      const nameParts = rawName.split(/\s+[-–—]\s+/);
      const shortName = nameParts[0].trim().slice(0, 24) || 'Voice';
      const subtitlePart = nameParts.slice(1).join(' · ').trim().slice(0, 24);
      const gender = inferGenderFromVoice({ name: rawName, labels: v?.labels });
      const category = String(v?.category || 'premade').toLowerCase();
      const isCustom = category !== 'premade';
      const accent = String(v?.labels?.accent || 'Multilingual').replace(/[_-]+/g, ' ').trim();
      const isHindiFriendly =
        /hindi|indian|hinglish|hi-in/i.test(`${rawName} ${accent} ${v?.description || ''}`) ||
        true;

      mapped.push({
        voiceId: vid,
        uri: `el:${vid}`,
        name: shortName,
        label: rawName,
        gender,
        engine: 'elevenlabs',
        engineVoice: vid,
        accent,
        tag: subtitlePart || formatTagFromLabels({ category, labels: v?.labels, accent }),
        description: v?.description || v?.labels?.description || undefined,
        previewUrl: typeof v?.preview_url === 'string' && v.preview_url.startsWith('https://') ? v.preview_url : undefined,
        category,
        isCustom,
        isHindiFriendly,
        styleHint: v?.labels?.description || v?.description || 'ElevenLabs studio voice',
      });
    }

    // Sort custom/library/Indian voices (e.g., Akshita) to the top of each gender list!
    const sortVoices = (a: NovaVoicePreset, b: NovaVoicePreset) => {
      const aIndia = /indian|hindi|hinglish|akshita/i.test(`${a.name} ${a.accent}`) ? 1 : 0;
      const bIndia = /indian|hindi|hinglish|akshita/i.test(`${b.name} ${b.accent}`) ? 1 : 0;
      if (aIndia !== bIndia) return bIndia - aIndia;
      if (Boolean(a.isCustom) !== Boolean(b.isCustom)) return a.isCustom ? -1 : 1;
      return a.name.localeCompare(b.name);
    };

    const girl = mapped.filter((v) => v.gender === 'female').sort(sortVoices);
    const boy = mapped.filter((v) => v.gender === 'male').sort(sortVoices);

    if (mapped.length > 0) {
      liveVoicesCache = {
        keyHash: fp,
        fetchedAt: Date.now(),
        voices: [...girl, ...boy],
      };
    }

    const finalGirl = girl.length > 0 ? girl : curatedGirl;
    const finalBoy = boy.length > 0 ? boy : curatedBoy;
    return {
      girl: finalGirl,
      boy: finalBoy,
      recommendedGirlVoiceId: finalGirl[0].voiceId,
      recommendedBoyVoiceId: finalBoy[0].voiceId,
      configured: true,
      liveSynced: mapped.length > 0,
    };
  } catch (err: any) {
    return {
      girl: curatedGirl,
      boy: curatedBoy,
      recommendedGirlVoiceId: DEFAULT_GIRL_ELEVENLABS_ID,
      recommendedBoyVoiceId: DEFAULT_BOY_ELEVENLABS_ID,
      configured: true,
      liveSynced: false,
      error: scrubSecretsFromText(String(err?.message || 'Could not reach ElevenLabs API.')),
    };
  } finally {
    clearTimeout(timer);
  }
}

function getModelFallbackChain(primary: ElevenLabsModelId): ElevenLabsModelId[] {
  const all: ElevenLabsModelId[] = [
    'eleven_multilingual_v2',
    'eleven_v3',
    'eleven_flash_v2_5',
  ];
  return [primary, ...all.filter((m) => m !== primary)];
}

export async function synthesizeElevenLabsSpeech(params: {
  text: string;
  preset: NovaVoicePreset;
  voiceTone?: string;
  modelId?: string;
  emotion?: SpeechEmotion;
}): Promise<
  | {
      ok: true;
      audio: Buffer;
      format: 'audio/mpeg';
      provider: 'elevenlabs';
      model: ElevenLabsModelId;
      engineVoice: string;
      displayLabel: string;
    }
  | {
      ok: false;
      code:
        | 'missing_key'
        | 'invalid_key'
        | 'quota_exceeded'
        | 'voice_not_found'
        | 'rate_limited'
        | 'timeout'
        | 'tts_error';
      message: string;
    }
> {
  const apiKey = getElevenLabsApiKey();
  if (!apiKey) {
    return {
      ok: false,
      code: 'missing_key',
      message:
        'Add ELEVENLABS_API_KEY in Settings > Secrets to activate real ElevenLabs studio voices.',
    };
  }

  const safeVoiceId = validateElevenLabsVoiceId(params.preset.voiceId);
  if (!safeVoiceId) {
    return {
      ok: false,
      code: 'voice_not_found',
      message: 'Selected ElevenLabs voice ID is invalid. Refresh Voices in Settings.',
    };
  }

  const primaryModel = resolveElevenLabsModel(params.modelId);
  const chain = getModelFallbackChain(primaryModel);

  let lastMessage = 'ElevenLabs voice temporarily unavailable.';

  for (let i = 0; i < chain.length; i++) {
    const model = chain[i];
    const voiceSettings = buildElevenLabsVoiceSettings(params.voiceTone, params.emotion, model);
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 12000);
    try {
      const endpoint = `${ELEVENLABS_API_BASE}/text-to-speech/${safeVoiceId}?output_format=${ELEVENLABS_OUTPUT_FORMAT}`;
      const bodyPayload: Record<string, unknown> = {
        text: params.text,
        model_id: model,
        voice_settings: voiceSettings,
      };

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'xi-api-key': apiKey,
          Accept: 'audio/mpeg',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(bodyPayload),
        signal: ctrl.signal,
      });

      if (res.ok) {
        const arr = await res.arrayBuffer();
        const audio = Buffer.from(arr);
        if (audio.length < 256) {
          lastMessage = 'ElevenLabs returned empty audio.';
          continue;
        }
        return {
          ok: true,
          audio,
          format: 'audio/mpeg',
          provider: 'elevenlabs',
          model,
          engineVoice: safeVoiceId,
          displayLabel: params.preset.name,
        };
      }

      const rawBody = await res.text().catch(() => '');
      const cleanBody = scrubSecretsFromText(rawBody).slice(0, 240);
      const isModelIssue =
        /model_not_found|unsupported.*model|does not exist.*model/i.test(cleanBody) ||
        (res.status === 400 && /model/i.test(cleanBody));

      if (res.status === 401) {
        return {
          ok: false,
          code: 'invalid_key',
          message: 'Invalid ELEVENLABS_API_KEY. Please check your key in Settings > Secrets.',
        };
      }
      if (
        /paid_plan_required|free_users_not_allowed|library.*voice|cannot use library/i.test(
          cleanBody
        )
      ) {
        return {
          ok: false,
          code: 'tts_error',
          message:
            'This Voice Library voice needs a paid ElevenLabs plan for API playback. Choose a premade voice like Jessica, Sarah, Laura, Liam, or Adam — or upgrade your ElevenLabs plan.',
        };
      }
      if (res.status === 402 || /quota_exceeded|insufficient_credit|credits/i.test(cleanBody)) {
        return {
          ok: false,
          code: 'quota_exceeded',
          message: 'ElevenLabs character credits finished on this API key.',
        };
      }
      if (res.status === 404 && !isModelIssue) {
        return {
          ok: false,
          code: 'voice_not_found',
          message: 'Voice not found on this ElevenLabs account. Tap Refresh Voices in Settings.',
        };
      }
      if (res.status === 429) {
        return {
          ok: false,
          code: 'rate_limited',
          message: 'ElevenLabs voice is busy for a moment. Tap Play again.',
        };
      }
      if (isModelIssue && i < chain.length - 1) {
        lastMessage = `Model ${model} unavailable; trying backup.`;
        continue;
      }

      lastMessage = `ElevenLabs voice failed (HTTP ${res.status}).`;
      return {
        ok: false,
        code: 'tts_error',
        message: lastMessage,
      };
    } catch (err: any) {
      const msg = String(err?.message || '');
      const isTimeout = err?.name === 'AbortError' || /abort|timeout/i.test(msg);
      if (isTimeout) {
        return {
          ok: false,
          code: 'timeout',
          message: 'ElevenLabs voice request timed out. Please try again.',
        };
      }
      lastMessage = scrubSecretsFromText(msg) || lastMessage;
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    ok: false,
    code: 'tts_error',
    message: lastMessage,
  };
}
