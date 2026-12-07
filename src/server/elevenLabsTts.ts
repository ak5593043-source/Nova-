import {
  ELEVENLABS_SAMAR_VOICE_ID,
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
const ACCOUNT_VOICES_CACHE_TTL_MS = 10 * 60_000;

let cooldownUntilMs = 0;
let lastCooldownReason: ElevenLabsErrorReason | null = null;
const voicePlanSkipUntil = new Map<string, number>();

interface AccountVoiceCacheEntry {
  fetchedAt: number;
  voices: Array<{ voice_id: string; name: string; category?: string; labels?: Record<string, string> }>;
}
let accountVoicesCache: AccountVoiceCacheEntry | null = null;

export function resetElevenLabsCooldown(): void {
  cooldownUntilMs = 0;
  lastCooldownReason = null;
  voicePlanSkipUntil.clear();
  accountVoicesCache = null;
}

/**
 * Discovers a voice by name (e.g. "Tara") inside the caller's own ElevenLabs account
 * via GET /v1/voices (cached for 10 minutes). This guarantees Tara works even when
 * the user added Tara to their personal ElevenLabs My Voices library with a custom ID
 * or on free/starter tiers where shared library IDs return 402 voice_plan_required.
 */
export async function resolveAccountElevenLabsVoiceId(
  preferredName = 'tara',
  options?: { apiKey?: string; fetchImpl?: typeof fetch; bypassCache?: boolean }
): Promise<{ voiceId: string; voiceName: string } | null> {
  const apiKey = (options?.apiKey ?? process.env.ELEVENLABS_API_KEY ?? '').trim();
  if (!apiKey) return null;

  const target = preferredName.trim().toLowerCase();
  if (!target) return null;

  const now = Date.now();
  const fetchFn = options?.fetchImpl ?? fetch;

  let voices: Array<{ voice_id: string; name: string; category?: string; labels?: Record<string, string> }> = [];
  if (
    !options?.bypassCache &&
    accountVoicesCache &&
    now - accountVoicesCache.fetchedAt < ACCOUNT_VOICES_CACHE_TTL_MS
  ) {
    voices = accountVoicesCache.voices;
  } else {
    try {
      const res = await fetchFn('https://api.elevenlabs.io/v1/voices', {
        headers: { 'xi-api-key': apiKey, Accept: 'application/json' },
        signal: AbortSignal.timeout(6000),
      });
      if (!res.ok) return null;
      const data: any = await res.json();
      const rawList = Array.isArray(data?.voices) ? data.voices : [];
      voices = rawList
        .filter((v: any) => v?.voice_id && v?.name)
        .map((v: any) => ({
          voice_id: String(v.voice_id),
          name: String(v.name),
          category: v.category ? String(v.category) : undefined,
          labels: v.labels && typeof v.labels === 'object' ? v.labels : undefined,
        }));
      accountVoicesCache = { fetchedAt: now, voices };
    } catch {
      return null;
    }
  }

  // Exact name match first (e.g. "Tara" or "Tara - Expressive"), then substring match
  const exact = voices.find((v) => v.name.trim().toLowerCase() === target);
  if (exact) {
    return { voiceId: exact.voice_id, voiceName: exact.name };
  }
  const startsWith = voices.find((v) => v.name.trim().toLowerCase().startsWith(target));
  if (startsWith) {
    return { voiceId: startsWith.voice_id, voiceName: startsWith.name };
  }
  const contains = voices.find((v) => v.name.toLowerCase().includes(target));
  if (contains) {
    return { voiceId: contains.voice_id, voiceName: contains.name };
  }
  return null;
}

const sharedAddAttemptedUntil = new Map<string, number>();
const SHARED_ADD_RETRY_TTL_MS = 10 * 60_000;

/**
 * Attempts to add a shared ElevenLabs Voice Library voice (e.g. Samar KWuQEGxZQtpWhRutt6g6)
 * into the caller's personal "My Voices" library via POST /v1/voices/add/{public_owner_id}/{voice_id}.
 * Returns true if added successfully so immediate retry can play the exact ElevenLabs voice.
 */
export async function tryAddSharedElevenLabsVoiceToAccount(
  voiceId: string,
  preferredName: string,
  options?: { apiKey?: string; fetchImpl?: typeof fetch }
): Promise<boolean> {
  const apiKey = (options?.apiKey ?? process.env.ELEVENLABS_API_KEY ?? '').trim();
  const cleanId = (voiceId || '').trim();
  if (!apiKey || !cleanId) return false;

  const now = Date.now();
  const nextAllowed = sharedAddAttemptedUntil.get(cleanId) || 0;
  if (now < nextAllowed) return false;
  sharedAddAttemptedUntil.set(cleanId, now + SHARED_ADD_RETRY_TTL_MS);

  const fetchFn = options?.fetchImpl ?? fetch;
  const headers = { 'xi-api-key': apiKey, Accept: 'application/json' };

  try {
    const searchRes = await fetchFn(
      `https://api.elevenlabs.io/v1/shared-voices?search=${encodeURIComponent(preferredName)}&page_size=25`,
      { headers, signal: AbortSignal.timeout(7000) }
    );
    if (!searchRes.ok) return false;
    const data: any = await searchRes.json();
    const list: any[] = Array.isArray(data?.voices) ? data.voices : [];
    const match = list.find((v) => String(v?.voice_id || '') === cleanId);
    const ownerId = match?.public_owner_id ? String(match.public_owner_id) : '';
    if (!ownerId) return false;

    const addRes = await fetchFn(
      `https://api.elevenlabs.io/v1/voices/add/${encodeURIComponent(ownerId)}/${encodeURIComponent(cleanId)}`,
      {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ new_name: match?.name || preferredName }),
        signal: AbortSignal.timeout(7000),
      }
    );
    if (addRes.ok) {
      voicePlanSkipUntil.delete(cleanId);
      accountVoicesCache = null;
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export function getElevenLabsStatus() {
  const configured = Boolean(process.env.ELEVENLABS_API_KEY?.trim());
  const inCooldown = Date.now() < cooldownUntilMs;
  const cachedTara = accountVoicesCache?.voices.find((v) =>
    v.name.toLowerCase().includes('tara')
  );
  const cachedSamar = accountVoicesCache?.voices.find(
    (v) => v.voice_id === ELEVENLABS_SAMAR_VOICE_ID || v.name.toLowerCase().includes('samar')
  );
  return {
    elevenLabsConfigured: configured,
    voiceName: cachedTara?.name || 'Tara',
    voiceId: cachedTara?.voice_id || ELEVENLABS_TARA_VOICE_ID,
    femaleVoice: {
      name: cachedTara?.name || 'Tara',
      voiceId: cachedTara?.voice_id || ELEVENLABS_TARA_VOICE_ID,
    },
    maleVoice: {
      name: cachedSamar?.name || 'Samar',
      voiceId: cachedSamar?.voice_id || ELEVENLABS_SAMAR_VOICE_ID,
    },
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

function getVoiceSettingsForTone(voiceTone?: string) {
  if (voiceTone === 'nova-expressive') {
    return {
      stability: 0.34,
      similarity_boost: 0.85,
      style: 0.48,
      use_speaker_boost: true,
    };
  }
  if (voiceTone === 'nova-calm') {
    return {
      stability: 0.46,
      similarity_boost: 0.82,
      style: 0.28,
      use_speaker_boost: true,
    };
  }
  return {
    stability: 0.4,
    similarity_boost: 0.84,
    style: 0.36,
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

  const voiceSettings = getVoiceSettingsForTone(options.voiceTone);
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
