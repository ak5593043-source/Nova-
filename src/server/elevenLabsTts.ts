import {
  ELEVENLABS_GUDDU_VOICE_ID,
  ELEVENLABS_TARA_VOICE_ID,
  splitSpeechIntoChunks,
} from './ttsHelper.ts';

export type ElevenLabsErrorReason =
  | 'missing_api_key'
  | 'invalid_api_key'
  | 'invalid_voice_id'
  | 'voice_plan_required'
  | 'quota_exceeded'
  | 'rate_limited'
  | 'network_error'
  | 'bad_response'
  | 'cooldown_active';

export interface ElevenLabsSynthesisResult {
  ok: boolean;
  audioBuffer?: Buffer;
  modelUsed?: string;
  chunksSynthesized?: number;
  reason?: ElevenLabsErrorReason;
  statusCode?: number;
}

export interface ElevenLabsSynthesisOptions {
  text: string;
  voiceId: string;
  voiceTone?: string;
  emotion?: string;
  fastMode?: boolean;
  apiKey?: string;
  fetchImpl?: typeof fetch;
  /** Skip circuit-breaker cooldown (useful for unit tests) */
  bypassCooldown?: boolean;
}

export const ELEVENLABS_PRIMARY_MODEL = 'eleven_multilingual_v2';
export const ELEVENLABS_FAST_MODEL = 'eleven_flash_v2_5';
const ELEVENLABS_API_BASE = 'https://api.elevenlabs.io/v1/text-to-speech';
const COOLDOWN_MS = 30_000;

const VOICE_PLAN_SKIP_TTL_MS = 5 * 60_000;

let cooldownUntilMs = 0;
let lastCooldownReason: ElevenLabsErrorReason | null = null;
const voicePlanSkipUntil = new Map<string, number>();

export function resetElevenLabsCooldown(): void {
  cooldownUntilMs = 0;
  lastCooldownReason = null;
  voicePlanSkipUntil.clear();
}

export function getElevenLabsStatus() {
  const configured = Boolean(process.env.ELEVENLABS_API_KEY?.trim());
  const inCooldown = Date.now() < cooldownUntilMs;
  return {
    elevenLabsConfigured: configured,
    voiceName: 'Tara',
    voiceId: ELEVENLABS_TARA_VOICE_ID,
    femaleVoice: { name: 'Tara', voiceId: ELEVENLABS_TARA_VOICE_ID },
    maleVoice: { name: 'Guddu', voiceId: ELEVENLABS_GUDDU_VOICE_ID },
    primaryModel: ELEVENLABS_PRIMARY_MODEL,
    fastModel: ELEVENLABS_FAST_MODEL,
    cooldownActive: inCooldown,
    lastFallbackReason: inCooldown ? lastCooldownReason : null,
    fallbackProviders: ['edge-neural', 'google-tts', 'browser-speech'] as const,
  };
}

export async function lookupElevenLabsVoices(searchQuery?: string): Promise<{
  configured: boolean;
  accountVoices: Array<{ voice_id: string; name: string; category?: string; labels?: Record<string, string> }>;
  sharedVoices: Array<{ voice_id: string; public_owner_id?: string; name: string; gender?: string; accent?: string; language?: string }>;
}> {
  const apiKey = (process.env.ELEVENLABS_API_KEY ?? '').trim();
  if (!apiKey) {
    return { configured: false, accountVoices: [], sharedVoices: [] };
  }

  const headers = { 'xi-api-key': apiKey, Accept: 'application/json' };
  const q = (searchQuery || '').trim();
  let accountVoices: Array<{ voice_id: string; name: string; category?: string; labels?: Record<string, string> }> = [];
  let sharedVoices: Array<{ voice_id: string; public_owner_id?: string; name: string; gender?: string; accent?: string; language?: string }> = [];

  try {
    const res = await fetch('https://api.elevenlabs.io/v1/voices', {
      headers,
      signal: AbortSignal.timeout(8000),
    });
    if (res.ok) {
      const data: any = await res.json();
      const all = Array.isArray(data?.voices) ? data.voices : [];
      accountVoices = all
        .filter((v: any) => !q || String(v?.name || '').toLowerCase().includes(q.toLowerCase()))
        .slice(0, 30)
        .map((v: any) => ({
          voice_id: String(v?.voice_id || ''),
          name: String(v?.name || ''),
          category: v?.category ? String(v.category) : undefined,
          labels: v?.labels && typeof v.labels === 'object' ? v.labels : undefined,
        }));
    }
  } catch {
    // Non-fatal
  }

  if (q) {
    try {
      const res = await fetch(
        `https://api.elevenlabs.io/v1/shared-voices?search=${encodeURIComponent(q)}&page_size=12`,
        { headers, signal: AbortSignal.timeout(8000) }
      );
      if (res.ok) {
        const data: any = await res.json();
        const all = Array.isArray(data?.voices) ? data.voices : [];
        sharedVoices = all.slice(0, 12).map((v: any) => ({
          voice_id: String(v?.voice_id || ''),
          public_owner_id: v?.public_owner_id ? String(v.public_owner_id) : undefined,
          name: String(v?.name || ''),
          gender: v?.gender ? String(v.gender) : undefined,
          accent: v?.accent ? String(v.accent) : undefined,
          language: v?.language ? String(v.language) : undefined,
        }));
      }
    } catch {
      // Non-fatal
    }
  }

  return { configured: true, accountVoices, sharedVoices };
}

/**
 * Classifies ElevenLabs HTTP error responses cleanly so the backend can
 * fail fast to fallback providers without leaking API keys or stalling chat.
 */
export function classifyElevenLabsError(
  status: number,
  responseBodyText = ''
): ElevenLabsErrorReason {
  const lower = responseBodyText.toLowerCase();

  if (
    status === 402 &&
    (lower.includes('paid_plan_required') ||
      lower.includes('payment_required') ||
      lower.includes('library') ||
      lower.includes('free_tier') ||
      lower.includes('free users'))
  ) {
    return 'voice_plan_required';
  }

  if (
    status === 402 ||
    lower.includes('quota_exceeded') ||
    lower.includes('insufficient_credits') ||
    lower.includes('character_limit')
  ) {
    return 'quota_exceeded';
  }

  if (status === 429 || lower.includes('too_many_requests') || lower.includes('rate_limit')) {
    return 'rate_limited';
  }

  if (
    status === 404 ||
    lower.includes('voice_not_found') ||
    lower.includes('invalid_voice') ||
    (status === 400 && lower.includes('voice'))
  ) {
    return 'invalid_voice_id';
  }

  if (
    status === 401 ||
    status === 403 ||
    lower.includes('invalid_api_key') ||
    lower.includes('missing_permissions') ||
    lower.includes('unauthorized')
  ) {
    return 'invalid_api_key';
  }

  return 'bad_response';
}

function getVoiceSettingsForTone(voiceTone?: string, emotion?: string) {
  const emo = (emotion || '').toLowerCase();

  // Base expressive emotional presets with calmer, slightly slower natural human cadence
  let stability = 0.36;
  let similarity_boost = 0.84;
  let style = 0.54;
  let speed = 0.89;

  if (voiceTone === 'nova-expressive') {
    stability = 0.31;
    similarity_boost = 0.85;
    style = 0.62;
    speed = 0.92;
  } else if (voiceTone === 'nova-calm') {
    stability = 0.44;
    similarity_boost = 0.82;
    style = 0.42;
    speed = 0.86;
  }

  // Modulate feelings dynamically according to live conversation emotion
  if (emo === 'empathetic' || emo === 'sad') {
    stability = Math.min(stability, 0.33);
    style = Math.max(style, 0.58);
    speed = Math.min(speed, 0.86);
  } else if (emo === 'happy' || emo === 'excited') {
    stability = Math.min(stability, 0.3);
    style = Math.max(style, 0.64);
    speed = Math.min(0.93, speed + 0.03);
  } else if (emo === 'calm') {
    speed = Math.min(speed, 0.86);
  }

  return {
    stability,
    similarity_boost,
    style,
    speed,
    use_speaker_boost: true,
  };
}

/**
 * Calls the official ElevenLabs TTS endpoint:
 *   POST https://api.elevenlabs.io/v1/text-to-speech/{voice_id}
 * using xi-api-key header from server-side ELEVENLABS_API_KEY.
 *
 * Supports English, Hindi, Hinglish, and long multi-paragraph AI responses
 * (via clean sentence-bounded chunking & MP3 concatenation).
 */
export async function synthesizeElevenLabsSpeech(
  options: ElevenLabsSynthesisOptions
): Promise<ElevenLabsSynthesisResult> {
  const apiKey = (options.apiKey ?? process.env.ELEVENLABS_API_KEY ?? '').trim();
  if (!apiKey) {
    return { ok: false, reason: 'missing_api_key' };
  }

  if (!options.bypassCooldown && Date.now() < cooldownUntilMs) {
    return {
      ok: false,
      reason: lastCooldownReason || 'cooldown_active',
    };
  }

  const voiceId = (options.voiceId || '').trim();
  if (!voiceId || !/^[A-Za-z0-9_-]{10,40}$/.test(voiceId)) {
    return { ok: false, reason: 'invalid_voice_id' };
  }

  const skipVoiceUntil = voicePlanSkipUntil.get(voiceId);
  if (!options.bypassCooldown && skipVoiceUntil && Date.now() < skipVoiceUntil) {
    return { ok: false, reason: 'voice_plan_required', statusCode: 402 };
  }

  const fastMode = Boolean(options.fastMode);
  const maxChunkChars = fastMode ? 800 : 1500;
  const maxTotalChars = fastMode ? 1200 : 4800;
  const chunks = splitSpeechIntoChunks(options.text, maxChunkChars, maxTotalChars);
  if (chunks.length === 0) {
    return { ok: false, reason: 'bad_response' };
  }

  const voiceSettings = getVoiceSettingsForTone(options.voiceTone, options.emotion);
  const modelsToTry = fastMode
    ? [ELEVENLABS_FAST_MODEL, ELEVENLABS_PRIMARY_MODEL]
    : [ELEVENLABS_PRIMARY_MODEL, ELEVENLABS_FAST_MODEL];
  const outputFormat = fastMode ? 'mp3_44100_64' : 'mp3_44100_128';
  const fetchFn = options.fetchImpl ?? fetch;

  const mp3Parts: Buffer[] = [];
  let activeModel = modelsToTry[0];

  for (const chunk of chunks) {
    let chunkBuf: Buffer | null = null;
    let lastReason: ElevenLabsErrorReason = 'network_error';
    let lastStatus: number | undefined;

    for (const modelId of modelsToTry) {
      try {
        const url = `${ELEVENLABS_API_BASE}/${encodeURIComponent(voiceId)}?output_format=${outputFormat}`;
        const response = await fetchFn(url, {
          method: 'POST',
          headers: {
            'xi-api-key': apiKey,
            'Content-Type': 'application/json',
            Accept: 'audio/mpeg',
          },
          body: JSON.stringify({
            text: chunk,
            model_id: modelId,
            voice_settings: voiceSettings,
          }),
          signal: AbortSignal.timeout(fastMode ? 7500 : 15000),
        });

        if (response.ok) {
          const arrBuf = await response.arrayBuffer();
          const buf = Buffer.from(arrBuf);
          if (buf.length > 200) {
            chunkBuf = buf;
            activeModel = modelId;
            break;
          }
          lastReason = 'bad_response';
        } else {
          lastStatus = response.status;
          const errText = await response.text().catch(() => '');
          lastReason = classifyElevenLabsError(response.status, errText);

          // Fail fast on auth, voice ID, plan-restricted library voice, quota, or rate-limit errors
          if (
            lastReason === 'invalid_api_key' ||
            lastReason === 'invalid_voice_id' ||
            lastReason === 'voice_plan_required' ||
            lastReason === 'quota_exceeded' ||
            lastReason === 'rate_limited'
          ) {
            if (lastReason === 'voice_plan_required') {
              voicePlanSkipUntil.set(voiceId, Date.now() + VOICE_PLAN_SKIP_TTL_MS);
            } else if (
              !options.bypassCooldown &&
              (lastReason === 'quota_exceeded' || lastReason === 'rate_limited')
            ) {
              cooldownUntilMs = Date.now() + COOLDOWN_MS;
              lastCooldownReason = lastReason;
            }
            console.warn(
              `[ElevenLabs TTS] Fallback triggered (${lastReason}, HTTP ${response.status}) — switching seamlessly to fallback voice.`
            );
            return { ok: false, reason: lastReason, statusCode: lastStatus };
          }
        }
      } catch {
        lastReason = 'network_error';
      }
    }

    if (!chunkBuf) {
      return { ok: false, reason: lastReason, statusCode: lastStatus };
    }
    mp3Parts.push(chunkBuf);
  }

  return {
    ok: true,
    audioBuffer: Buffer.concat(mp3Parts),
    modelUsed: activeModel,
    chunksSynthesized: mp3Parts.length,
  };
}
