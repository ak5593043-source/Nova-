import { Groq } from 'groq-sdk';
import { GoogleGenAI } from '@google/genai';
import { collectProviderApiKeys, selectAccountKeyOrder } from './apiPool.ts';
import { getUserProviderKey } from './providers/providerKeyStore.ts';

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface ModelOption {
  id: string;
  name: string;
  description: string;
  supportsVision?: boolean;
  provider?: 'groq' | 'gemini';
}

export const POPULAR_MODELS: ModelOption[] = [
  {
    id: 'llama-3.3-70b-versatile',
    name: 'Llama 3.3 70B Versatile (Recommended)',
    description: 'High-accuracy coding, debugging, reasoning & multilingual replies',
    provider: 'groq',
  },
  {
    id: 'openai/gpt-oss-120b',
    name: 'GPT-OSS 120B (Pro Architecture)',
    description: '120B flagship architecture for hard coding, system design & algorithms',
    provider: 'groq',
  },
  {
    id: 'gemini-4-hydrogen',
    name: 'Gemini 4 Hydrogen (Deep Thinking + Vision)',
    description: 'Deep step-by-step code architecture, debugging & multimodal vision',
    supportsVision: true,
    provider: 'gemini',
  },
  {
    id: 'deepseek-r1-distill-llama-70b',
    name: 'DeepSeek R1 Distill 70B',
    description: 'Chain-of-thought mathematical, DSA & logical problem solving',
    provider: 'groq',
  },
  {
    id: 'llama-3.1-8b-instant',
    name: 'Llama 3.1 8B Instant',
    description: 'Ultra-fast lightweight replies for casual chat',
    provider: 'groq',
  },
  {
    id: 'llama-3.2-11b-vision-preview',
    name: 'Llama 3.2 11B Vision',
    description: 'Multimodal vision and document comprehension model',
    supportsVision: true,
    provider: 'groq',
  },
];

const groqClientCache = new Map<string, Groq>();
const geminiClientCache = new Map<string, GoogleGenAI>();

function getOrCreateGroqClient(apiKey: string): Groq {
  let client = groqClientCache.get(apiKey);
  if (!client) {
    client = new Groq({ apiKey });
    groqClientCache.set(apiKey, client);
  }
  return client;
}

function getOrCreateGeminiClient(apiKey: string): GoogleGenAI {
  let client = geminiClientCache.get(apiKey);
  if (!client) {
    client = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
    geminiClientCache.set(apiKey, client);
  }
  return client;
}

export function createEphemeralGroqClient(apiKey: string): Groq {
  return new Groq({ apiKey: apiKey.trim() });
}

export function createEphemeralGeminiClient(apiKey: string): GoogleGenAI {
  return new GoogleGenAI({
    apiKey: apiKey.trim(),
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export function hasEnvGroqKey(): boolean {
  return collectProviderApiKeys('GROQ_API_KEY', 'GROQ_API_KEYS').length > 0;
}

export function hasEnvGeminiKey(): boolean {
  return collectProviderApiKeys('GEMINI_API_KEY', 'GEMINI_API_KEYS').length > 0;
}

export function getGroqClientsForAccount(accountId = 'default'): Groq[] {
  const userKey = getUserProviderKey('groq', accountId);
  const envKeys = selectAccountKeyOrder(
    collectProviderApiKeys('GROQ_API_KEY', 'GROQ_API_KEYS'),
    accountId
  );
  const mergedKeys = userKey
    ? [userKey, ...envKeys.filter((k) => k !== userKey)]
    : envKeys;
  return mergedKeys.map(getOrCreateGroqClient);
}

export function getGeminiClientsForAccount(accountId = 'default'): GoogleGenAI[] {
  const userKey = getUserProviderKey('gemini', accountId);
  const envKeys = selectAccountKeyOrder(
    collectProviderApiKeys('GEMINI_API_KEY', 'GEMINI_API_KEYS'),
    accountId
  );
  const mergedKeys = userKey
    ? [userKey, ...envKeys.filter((k) => k !== userKey)]
    : envKeys;
  return mergedKeys.map(getOrCreateGeminiClient);
}

export function getGroqClient(accountId = 'default'): Groq | null {
  const clients = getGroqClientsForAccount(accountId);
  return clients.length > 0 ? clients[0] : null;
}

export function getGeminiClient(accountId = 'default'): GoogleGenAI | null {
  const clients = getGeminiClientsForAccount(accountId);
  return clients.length > 0 ? clients[0] : null;
}

const MODEL_CACHE_TTL_MS = 10 * 60 * 1000;
let cachedGroqModelIds: Set<string> | null = null;
let cachedGroqModelsRaw: any[] = [];
let cachedGroqModelsAt = 0;
let inFlightModelFetch: Promise<Set<string> | null> | null = null;

async function refreshGroqModelsCache(groq: Groq): Promise<Set<string> | null> {
  if (inFlightModelFetch) {
    return inFlightModelFetch;
  }

  inFlightModelFetch = (async () => {
    try {
      const list = await groq.models.list();
      const raw = Array.isArray(list.data) ? list.data : [];
      const ids = new Set<string>(raw.map((m: any) => m.id));
      if (ids.size > 0) {
        cachedGroqModelIds = ids;
        cachedGroqModelsRaw = raw;
        cachedGroqModelsAt = Date.now();
      }
      return cachedGroqModelIds;
    } catch (err: any) {
      console.warn('Failed to refresh Groq models cache:', err.message);
      return cachedGroqModelIds;
    } finally {
      inFlightModelFetch = null;
    }
  })();

  return inFlightModelFetch;
}

export function warmGroqModelsCache(): void {
  const groq = getGroqClient();
  if (groq) {
    void refreshGroqModelsCache(groq);
  }
}

export async function fetchAvailableModels(): Promise<ModelOption[]> {
  const groq = getGroqClient();
  if (!groq) {
    return POPULAR_MODELS;
  }

  try {
    const isFresh = cachedGroqModelIds && Date.now() - cachedGroqModelsAt < MODEL_CACHE_TTL_MS;
    if (!isFresh) {
      await refreshGroqModelsCache(groq);
    }

    const groqIds = cachedGroqModelIds;
    if (!groqIds || groqIds.size === 0) {
      return POPULAR_MODELS;
    }

    const NON_CHAT_MODEL_RE = /(whisper|prompt-guard|safeguard|orpheus|playai|tts|distil-whisper)/i;

    // Preserve Gemini models alongside active Groq models
    const available = POPULAR_MODELS.filter((m) => m.provider === 'gemini' || groqIds.has(m.id));

    // Add any remaining Groq chat models (excluding audio/TTS/guard models)
    for (const m of cachedGroqModelsRaw) {
      if (
        !NON_CHAT_MODEL_RE.test(String(m.id || '')) &&
        !available.some((item) => item.id === m.id) &&
        (m as any).active !== false
      ) {
        available.push({
          id: m.id,
          name: m.id,
          description: `Groq active model (${m.owned_by || 'open'})`,
          supportsVision: m.id.includes('vision'),
          provider: 'groq',
        });
      }
    }

    return available.length > 0 ? available : POPULAR_MODELS;
  } catch (err: any) {
    console.warn('Failed to fetch dynamic Groq models list:', err.message);
    return POPULAR_MODELS;
  }
}

export const GROQ_FALLBACK_CANDIDATES = [
  'openai/gpt-oss-120b',
  'openai/gpt-oss-20b',
  'qwen/qwen3.8-27b',
  'llama-3.3-70b-versatile',
  'llama-3.1-8b-instant',
];

const FAST_KNOWN_GROQ_MODELS = new Set([
  'openai/gpt-oss-120b',
  'openai/gpt-oss-20b',
  'qwen/qwen3.8-27b',
  'llama-3.3-70b-versatile',
  'llama-3.1-8b-instant',
]);

export async function getWorkingGroqModel(groq: Groq, preferredModel: string): Promise<string> {
  const now = Date.now();
  const isCacheFresh = cachedGroqModelIds && now - cachedGroqModelsAt < MODEL_CACHE_TTL_MS;

  if (!isCacheFresh) {
    // Trigger background refresh without blocking first-token latency for standard known models
    if (preferredModel && FAST_KNOWN_GROQ_MODELS.has(preferredModel)) {
      void refreshGroqModelsCache(groq);
      if (cachedGroqModelIds && !cachedGroqModelIds.has(preferredModel)) {
        for (const candidate of GROQ_FALLBACK_CANDIDATES) {
          if (cachedGroqModelIds.has(candidate)) return candidate;
        }
      }
      return preferredModel;
    }
    await refreshGroqModelsCache(groq);
  }

  const availableIds = cachedGroqModelIds;
  if (availableIds && availableIds.size > 0) {
    if (availableIds.has(preferredModel)) {
      return preferredModel;
    }

    for (const candidate of GROQ_FALLBACK_CANDIDATES) {
      if (availableIds.has(candidate)) {
        return candidate;
      }
    }

    const firstId = availableIds.values().next().value;
    if (firstId) return firstId;
  }

  return preferredModel || 'llama-3.3-70b-versatile';
}
