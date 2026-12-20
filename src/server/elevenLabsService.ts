import {
  getUserProviderKey,
  getUserProviderKeyMeta,
  scrubSecretsFromText,
} from './providers/providerKeyStore.ts';

const ELEVENLABS_BASE_URL = 'https://api.elevenlabs.io/v1';
const VOICE_ID_RE = /^[A-Za-z0-9_-]{8,64}$/;

export type ElevenLabsModelId = 'eleven_flash_v2_5' | 'eleven_multilingual_v2';

export interface DiscoveredElevenLabsVoice {
  voiceId: string;
  uri: `elevenlabs:${string}`;
  name: string;
  gender: 'male' | 'female';
  accent: string;
  description: string;
  category: string;
  isHindiFriendly: boolean;
  score: number;
  previewUrl?: string;
}

export interface ElevenLabsVoiceCatalog {
  girl: DiscoveredElevenLabsVoice[];
  boy: DiscoveredElevenLabsVoice[];
  recommendedGirlVoiceId: string | null;
  recommendedBoyVoiceId: string | null;
  fetchedAt: number;
}

export interface ElevenLabsKeyResolution {
  apiKey: string;
  source: 'env' | 'vault';
  maskedKey: string;
  updatedAt: number | null;
}

const voiceCatalogCache = new Map<string, ElevenLabsVoiceCatalog>();
const VOICE_CACHE_TTL_MS = 10 * 60 * 1000;

export function isValidElevenLabsVoiceId(value: unknown): value is string {
  return typeof value === 'string' && VOICE_ID_RE.test(value.trim());
}

export function extractElevenLabsVoiceId(raw?: string | null): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  const match = /^elevenlabs:([A-Za-z0-9_-]{8,64})$/i.exec(trimmed);
  if (match) return match[1];
  if (VOICE_ID_RE.test(trimmed)) return trimmed;
  return null;
}

export function resolveElevenLabsApiKey(accountId?: string | null): ElevenLabsKeyResolution | null {
  const envKey = process.env.ELEVENLABS_API_KEY?.trim();
  if (envKey && envKey.length >= 10) {
    return {
      apiKey: envKey,
      source: 'env',
      maskedKey: envKey.length >= 12 ? `••••${envKey.slice(-4)}` : '••••••••',
      updatedAt: null,
    };
  }

  const vaultKey = getUserProviderKey('elevenlabs', accountId);
  if (vaultKey) {
    const meta = getUserProviderKeyMeta('elevenlabs', accountId);
    return {
      apiKey: vaultKey,
      source: 'vault',
      maskedKey: meta.maskedKey || '••••••••',
      updatedAt: meta.updatedAt,
    };
  }

  return null;
}

export function clearElevenLabsVoiceCache(accountId?: string | null): void {
  if (accountId) {
    voiceCatalogCache.delete(accountId);
  } else {
    voiceCatalogCache.clear();
  }
}

export function getCachedElevenLabsCatalog(accountId: string): ElevenLabsVoiceCatalog | null {
  const cached = voiceCatalogCache.get(accountId);
  if (!cached) return null;
  if (Date.now() - cached.fetchedAt > VOICE_CACHE_TTL_MS) {
    voiceCatalogCache.delete(accountId);
    return null;
  }
  return cached;
}

function detectVoiceGender(raw: any): 'male' | 'female' {
  const labelGender = String(raw?.labels?.gender || '').toLowerCase();
  if (labelGender === 'female') return 'female';
  if (labelGender === 'male') return 'male';

  const haystack = [
    raw?.name,
    raw?.description,
    raw?.labels?.description,
    raw?.labels?.accent,
    raw?.labels?.use_case,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();

  if (
    /\b(female|woman|girl|lady|she|her|sia|reyanshi|tarini|kanika|priya|ananya|meera|kavya|riya|sarah|aria|rachel|jessica|laura|charlotte|bella|elli|lily|matilda|alice|domi|freya|gigi|grace|mimi|nicole|serena)\b/i.test(
      haystack
    )
  ) {
    return 'female';
  }
  return 'male';
}

function scoreElevenLabsVoice(
  raw: any,
  gender: 'male' | 'female',
  isPaidTier: boolean
): { score: number; isHindiFriendly: boolean } {
  const name = String(raw?.name || '').toLowerCase();
  const accent = String(raw?.labels?.accent || '').toLowerCase();
  const desc = [
    raw?.description,
    raw?.labels?.description,
    raw?.labels?.use_case,
    raw?.labels?.language,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  const verifiedLangs = Array.isArray(raw?.verified_languages)
    ? raw.verified_languages.map((l: any) => String(l?.language || '').toLowerCase())
    : [];

  let score = 0;
  const labelLang = String(raw?.labels?.language || '').toLowerCase();
  const hasExplicitHindiText =
    /\b(hindi|hinglish|indian|india|hi-in|desi|bharat|bollywood|mumbai|delhi)\b/i.test(`${name} ${accent} ${desc}`) ||
    labelLang === 'hi' ||
    labelLang.startsWith('hi-');
  const hasVerifiedHindi = verifiedLangs.some((l: string) => l === 'hi' || l.startsWith('hi-'));
  const isHindiFriendly = hasExplicitHindiText || hasVerifiedHindi;
  const isPremade = String(raw?.category || '').toLowerCase() === 'premade';
  const isCustomOrPro = raw?.category === 'professional' || raw?.category === 'cloned' || raw?.category === 'generated';

  if (hasExplicitHindiText) score += 160;
  else if (hasVerifiedHindi) score += 90;

  if (accent.includes('indian')) score += 50;

  // On Free API tier, ElevenLabs blocks library/professional voices via API (HTTP 402 paid_plan_required).
  // Prioritize guaranteed-working premade voices when on free/unknown tier; prioritize native Hindi pro voices when paid.
  if (isPaidTier) {
    if (isCustomOrPro && isHindiFriendly) score += 75;
    else if (raw?.category === 'professional') score += 20;
    else if (raw?.category === 'cloned' || raw?.category === 'generated') score += 10;
  } else {
    if (isPremade) score += 220;
    else if (raw?.category === 'cloned') score += 120;
  }

  // Prefer natural conversational/assistant tones over harsh customer-care/IVR/sales tones
  if (/\b(customer care|ivr|call center|numbers trained|telemark|ad\b|promo)\b/i.test(`${name} ${desc}`)) {
    score -= 35;
  }

  if (gender === 'female') {
    if (/\b(tara|sia|reyanshi|tarini|kanika|priya|ananya|kavya|riya|nisha|zoya|meera|aanya|diya|isha|kajal|neha|pooja|shruti|sneha)\b/i.test(name)) score += 65;
    if (/\b(jessica|sarah|aria|rachel|laura|lily|matilda|charlotte|bella|alice|serena)\b/i.test(name)) score += 25;
    if (/\b(warm|melodic|sweet|soft|natural|expressive|conversational|calm|friendly|engaging|soothing|romantic|playful)\b/i.test(`${name} ${desc}`)) {
      score += 22;
    }
    if (/\b(young|middle[- ]aged)\b/i.test(String(raw?.labels?.age || ''))) score += 8;
  } else {
    if (/\b(guddu|samar|vikram|raunak|taksh|kabir|rohan|arjun|dev|aryan|aaryan|amit|rahul|veer|kunal|varun)\b/i.test(name)) score += 65;
    if (/\b(chris|george|adam|brian|daniel|charlie|callum|liam|eric|will)\b/i.test(name)) score += 25;
    if (/\b(deep|warm|calm|clear|natural|conversational|confident|smooth|friendly|expressive)\b/i.test(`${name} ${desc}`)) {
      score += 22;
    }
  }

  return { score, isHindiFriendly };
}

function classifyHttpError(status: number, bodyText: string, apiKey: string, accountId?: string | null): {
  code: 'invalid_key' | 'paid_plan_required' | 'quota_exceeded' | 'rate_limited' | 'voice_not_found' | 'upstream_error';
  message: string;
} {
  const scrubbed = scrubSecretsFromText(bodyText.slice(0, 300), accountId).split(apiKey).join('[REDACTED_KEY]');
  if (status === 401 || /invalid_api_key|unauthorized/i.test(scrubbed)) {
    return { code: 'invalid_key', message: 'ElevenLabs API key is invalid or unauthorized.' };
  }
  if (/paid_plan_required|free users cannot use library voices|upgrade your subscription/i.test(scrubbed)) {
    return {
      code: 'paid_plan_required',
      message: 'This library voice requires a paid ElevenLabs plan. Premade voices work on the free plan.',
    };
  }
  if (status === 402 || /quota_exceeded|insufficient|credit/i.test(scrubbed)) {
    return { code: 'quota_exceeded', message: 'ElevenLabs credits/quota are exhausted on this account.' };
  }
  if (status === 429) {
    return { code: 'rate_limited', message: 'ElevenLabs rate limit reached. Please retry in a moment.' };
  }
  if (status === 404 || /voice_not_found/i.test(scrubbed)) {
    return { code: 'voice_not_found', message: 'Selected ElevenLabs voice was not found on this account.' };
  }
  return { code: 'upstream_error', message: 'ElevenLabs could not process the voice request right now.' };
}

async function detectIsPaidTier(apiKey: string): Promise<boolean> {
  try {
    const res = await fetch(`${ELEVENLABS_BASE_URL}/user/subscription`, {
      method: 'GET',
      headers: { 'xi-api-key': apiKey, Accept: 'application/json' },
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) return false;
    const data = await res.json().catch(() => null);
    const tier = String(data?.tier || '').toLowerCase();
    return Boolean(tier && tier !== 'free');
  } catch {
    return false;
  }
}

export async function fetchElevenLabsVoices(
  apiKey: string,
  accountId: string,
  forceRefresh = false
): Promise<{ ok: true; catalog: ElevenLabsVoiceCatalog } | { ok: false; code: string; message: string }> {
  if (!forceRefresh) {
    const cached = getCachedElevenLabsCatalog(accountId);
    if (cached) return { ok: true, catalog: cached };
  }

  try {
    const [res, isPaidTier] = await Promise.all([
      fetch(`${ELEVENLABS_BASE_URL}/voices`, {
        method: 'GET',
        headers: {
          'xi-api-key': apiKey,
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(9000),
      }),
      detectIsPaidTier(apiKey),
    ]);

    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      const classified = classifyHttpError(res.status, errBody, apiKey, accountId);
      return { ok: false, code: classified.code, message: classified.message };
    }

    const data = await res.json();
    const rawVoices: any[] = Array.isArray(data?.voices) ? data.voices : [];
    const girl: DiscoveredElevenLabsVoice[] = [];
    const boy: DiscoveredElevenLabsVoice[] = [];

    for (const v of rawVoices) {
      const voiceId = String(v?.voice_id || '').trim();
      if (!isValidElevenLabsVoiceId(voiceId)) continue;
      const gender = detectVoiceGender(v);
      const { score, isHindiFriendly } = scoreElevenLabsVoice(v, gender, isPaidTier);
      const item: DiscoveredElevenLabsVoice = {
        voiceId,
        uri: `elevenlabs:${voiceId}`,
        name: String(v?.name || 'Voice').trim().slice(0, 64),
        gender,
        accent: String(v?.labels?.accent || (isHindiFriendly ? 'Hindi / Indian' : 'Multilingual')).trim().slice(0, 40),
        description: String(v?.labels?.description || v?.description || '').trim().slice(0, 120),
        category: String(v?.category || 'premade').trim().slice(0, 32),
        isHindiFriendly,
        score,
        ...(typeof v?.preview_url === 'string' && v.preview_url.startsWith('https://')
          ? { previewUrl: v.preview_url }
          : {}),
      };
      if (gender === 'female') girl.push(item);
      else boy.push(item);
    }

    girl.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
    boy.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));

    const catalog: ElevenLabsVoiceCatalog = {
      girl: girl.slice(0, 20),
      boy: boy.slice(0, 20),
      recommendedGirlVoiceId: girl[0]?.voiceId || null,
      recommendedBoyVoiceId: boy[0]?.voiceId || null,
      fetchedAt: Date.now(),
    };
    voiceCatalogCache.set(accountId, catalog);
    return { ok: true, catalog };
  } catch (err: any) {
    const isTimeout = err?.name === 'TimeoutError' || err?.name === 'AbortError';
    return {
      ok: false,
      code: isTimeout ? 'timeout' : 'network_error',
      message: isTimeout
        ? 'ElevenLabs verification timed out. Please try again.'
        : 'Could not reach ElevenLabs servers. Check your connection.',
    };
  }
}

export async function synthesizeElevenLabsSpeech(params: {
  apiKey: string;
  accountId: string;
  text: string;
  voiceId: string;
  modelId: ElevenLabsModelId;
  speed?: number;
  voiceTone?: string;
}): Promise<{ ok: true; audio: Buffer } | { ok: false; code: string; message: string }> {
  const voiceId = params.voiceId.trim();
  if (!isValidElevenLabsVoiceId(voiceId)) {
    return { ok: false, code: 'voice_not_found', message: 'Invalid ElevenLabs voice ID.' };
  }

  const clampedSpeed = Math.max(0.75, Math.min(1.2, Number(params.speed || 1.0) || 1.0));
  const stability =
    params.voiceTone === 'nova-expressive' ? 0.36 : params.voiceTone === 'nova-calm' ? 0.62 : 0.48;
  const similarityBoost = params.voiceTone === 'nova-calm' ? 0.78 : 0.82;
  const style = params.voiceTone === 'nova-expressive' ? 0.35 : params.voiceTone === 'nova-calm' ? 0.08 : 0.18;

  try {
    const endpoint = `${ELEVENLABS_BASE_URL}/text-to-speech/${encodeURIComponent(voiceId)}?output_format=mp3_44100_128`;
    const body: Record<string, any> = {
      text: params.text,
      model_id: params.modelId,
      voice_settings: {
        stability,
        similarity_boost: similarityBoost,
        use_speaker_boost: true,
        ...(params.modelId === 'eleven_multilingual_v2' ? { style } : {}),
        speed: clampedSpeed,
      },
    };

    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'xi-api-key': params.apiKey,
        'Content-Type': 'application/json',
        Accept: 'audio/mpeg',
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(14000),
    });

    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      const classified = classifyHttpError(res.status, errBody, params.apiKey, params.accountId);
      return { ok: false, code: classified.code, message: classified.message };
    }

    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < 256) {
      return { ok: false, code: 'upstream_error', message: 'ElevenLabs returned empty audio.' };
    }
    return { ok: true, audio: buf };
  } catch (err: any) {
    const isTimeout = err?.name === 'TimeoutError' || err?.name === 'AbortError';
    return {
      ok: false,
      code: isTimeout ? 'timeout' : 'network_error',
      message: isTimeout
        ? 'ElevenLabs audio generation timed out.'
        : 'Could not reach ElevenLabs servers.',
    };
  }
}
