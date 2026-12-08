import {
  type ProviderAdapter,
  type ProviderId,
  type ProviderModelInfo,
  type ProviderStreamParams,
  type ProviderStreamResult,
  extractCleanErrorMessage,
} from './types.ts';
import {
  PROVIDER_DOCS_URLS,
  getUserProviderKey,
  scrubSecretsFromText,
} from './providerKeyStore.ts';
import { ThinkTagStreamFilter } from './thinkFilter.ts';

export interface OpenAICompatibleConfig {
  id: ProviderId;
  name: string;
  role: 'primary' | 'backup' | 'multi-model';
  engineRoleLabel?: string;
  optional?: boolean;
  docsUrl?: string;
  baseUrlEnv?: string;
  defaultBaseUrl: string;
  apiKeyEnv: string;
  fallbackApiKeyEnv?: string;
  modelEnv?: string;
  nameEnv?: string;
  /** Optional dedicated auth-check endpoint (e.g. OpenRouter `/auth/key`) so invalid keys never pass falsely */
  authTestPath?: string;
  /** Optional free-tier fallback model if a requested model returns 404/429 before emitting tokens */
  fallbackModel?: string;
  /** Clear user-facing hint when authentication/verification fails */
  verificationErrorHint?: string;
  supportsVision: boolean;
  defaultFastModel: string;
  defaultBalancedModel: string;
  defaultReasoningModel: string;
  staticModels: Omit<ProviderModelInfo, 'provider' | 'providerLabel'>[];
  extraHeaders?: () => Record<string, string>;
  envHint: string;
}

const MODELS_CACHE_TTL_MS = 5 * 60 * 1000;

export class OpenAICompatibleAdapter implements ProviderAdapter {
  readonly id: ProviderId;
  readonly role: 'primary' | 'backup' | 'multi-model';
  readonly engineRoleLabel: string;
  readonly optional: boolean;
  readonly docsUrl?: string;
  readonly supportsVision: boolean;
  readonly envHint: string;

  private readonly config: OpenAICompatibleConfig;
  private cachedModels: { items: ProviderModelInfo[]; fetchedAt: number } | null = null;

  constructor(config: OpenAICompatibleConfig) {
    this.config = config;
    this.id = config.id;
    this.role = config.role;
    this.engineRoleLabel = config.engineRoleLabel || 'Fallback Engine';
    this.optional = Boolean(config.optional);
    this.docsUrl = config.docsUrl || PROVIDER_DOCS_URLS[config.id];
    this.supportsVision = config.supportsVision;
    this.envHint = config.envHint;
  }

  get name(): string {
    if (this.config.nameEnv) {
      const override = process.env[this.config.nameEnv]?.trim();
      if (override) return override;
    }
    return this.config.name;
  }

  get defaultFastModel(): string {
    if (this.config.modelEnv) {
      const override = process.env[this.config.modelEnv]?.trim();
      if (override) return override;
    }
    return this.config.defaultFastModel;
  }

  get defaultBalancedModel(): string {
    if (this.config.modelEnv) {
      const override = process.env[this.config.modelEnv]?.trim();
      if (override) return override;
    }
    return this.config.defaultBalancedModel;
  }

  get defaultReasoningModel(): string {
    if (this.config.modelEnv) {
      const override = process.env[this.config.modelEnv]?.trim();
      if (override) return override;
    }
    return this.config.defaultReasoningModel;
  }

  hasEnvKey(): boolean {
    const primary = process.env[this.config.apiKeyEnv]?.trim();
    if (primary && primary.length > 5 && !primary.startsWith('MY_')) return true;
    if (this.config.fallbackApiKeyEnv) {
      const fb = process.env[this.config.fallbackApiKeyEnv]?.trim();
      if (fb && fb.length > 5 && !fb.startsWith('MY_')) return true;
    }
    return false;
  }

  private getApiKey(accountId?: string | null, overrideApiKey?: string): string | null {
    const override = overrideApiKey?.trim();
    if (override && override.length > 5) return override;

    const userKey = getUserProviderKey(this.id, accountId);
    if (userKey && userKey.length > 5) return userKey;

    const primary = process.env[this.config.apiKeyEnv]?.trim();
    if (primary && primary.length > 5 && !primary.startsWith('MY_')) return primary;

    if (this.config.fallbackApiKeyEnv) {
      const fb = process.env[this.config.fallbackApiKeyEnv]?.trim();
      if (fb && fb.length > 5 && !fb.startsWith('MY_')) return fb;
    }
    return null;
  }

  private getBaseUrl(): string | null {
    const raw = this.config.baseUrlEnv
      ? process.env[this.config.baseUrlEnv]?.trim() || this.config.defaultBaseUrl
      : this.config.defaultBaseUrl;
    if (!raw) return null;
    return raw.replace(/\/+$/, '');
  }

  isConfigured(accountId?: string | null): boolean {
    return Boolean(this.getApiKey(accountId) && this.getBaseUrl());
  }

  async testConnection(
    accountId?: string | null,
    overrideApiKey?: string
  ): Promise<{
    ok: boolean;
    latencyMs: number;
    detail: string;
    httpStatus?: number;
  }> {
    const startedAt = Date.now();
    const baseUrl = this.getBaseUrl();
    const apiKey = this.getApiKey(accountId, overrideApiKey);
    if (!baseUrl || !apiKey) {
      return {
        ok: false,
        latencyMs: 0,
        detail: this.optional
          ? `${this.name} is optional and not configured.`
          : `${this.envHint} is not configured yet.`,
        httpStatus: 401,
      };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7_500);

    try {
      // Run a tiny 1-token chat completion probe so subscription/quota/model blocks are caught honestly!
      const useAuthPathOnly = Boolean(this.config.authTestPath);
      const res = useAuthPathOnly
        ? await fetch(`${baseUrl}${this.config.authTestPath}`, {
            method: 'GET',
            headers: {
              Authorization: `Bearer ${apiKey}`,
              ...(this.config.extraHeaders ? this.config.extraHeaders() : {}),
            },
            signal: controller.signal,
          })
        : await fetch(`${baseUrl}/chat/completions`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${apiKey}`,
              ...(this.config.extraHeaders ? this.config.extraHeaders() : {}),
            },
            body: JSON.stringify({
              model: this.defaultFastModel,
              messages: [{ role: 'user', content: 'Reply OK' }],
              max_tokens: 6,
              stream: false,
            }),
            signal: controller.signal,
          });
      const latencyMs = Date.now() - startedAt;

      if (!res.ok) {
        const bodyText = await res.text().catch(() => '');
        const cleanErr = scrubSecretsFromText(
          extractCleanErrorMessage(bodyText || res.statusText || `HTTP ${res.status}`),
          accountId
        );
        const isSubscription = /subscription|billing|payment|upgrade plan/i.test(cleanErr) || res.status === 402;
        const needsVerification =
          !isSubscription &&
          (res.status === 401 ||
            res.status === 403 ||
            /verify|verification|phone|account|unauthorized|invalid/i.test(cleanErr));

        return {
          ok: false,
          latencyMs,
          detail: isSubscription
            ? `${this.name}: subscription required on this API key.`
            : needsVerification
            ? this.config.verificationErrorHint ||
              `Authentication failed (${res.status}): check your ${this.name} API key.`
            : res.status === 429
            ? `${this.name} rate limit reached (429).`
            : cleanErr.slice(0, 140),
          httpStatus: res.status,
        };
      }

      const json: any = await res.json().catch(() => ({}));
      if (this.config.authTestPath === '/auth/key') {
        const isFreeTier = Boolean(json?.data?.is_free_tier);
        const label = typeof json?.data?.label === 'string' ? json.data.label.trim() : '';
        return {
          ok: true,
          latencyMs,
          detail: label
            ? `Working (${label}${isFreeTier ? ' · Free Tier' : ''})`
            : `Working (${this.name}${isFreeTier ? ' · Free Tier' : ''})`,
          httpStatus: res.status,
        };
      }

      return {
        ok: true,
        latencyMs,
        detail: `Working (${this.defaultFastModel} ready)`,
        httpStatus: res.status,
      };
    } catch (err: any) {
      const latencyMs = Date.now() - startedAt;
      if (err?.name === 'AbortError') {
        return {
          ok: false,
          latencyMs,
          detail: `${this.name} connection timed out (7.5s).`,
          httpStatus: 504,
        };
      }
      return {
        ok: false,
        latencyMs,
        detail: scrubSecretsFromText(
          extractCleanErrorMessage(err?.message || `${this.name} connection failed`),
          accountId
        ),
      };
    } finally {
      clearTimeout(timer);
    }
  }

  async listModels(accountId?: string | null): Promise<ProviderModelInfo[]> {
    const label = this.name;
    const baseStatic: ProviderModelInfo[] = this.config.staticModels.map((m) => ({
      ...m,
      provider: this.id,
      providerLabel: label,
    }));

    if (this.config.modelEnv) {
      const envModel = process.env[this.config.modelEnv]?.trim();
      if (envModel && !baseStatic.some((m) => m.id === envModel)) {
        baseStatic.unshift({
          id: envModel,
          name: `${envModel} (${label})`,
          provider: this.id,
          providerLabel: label,
          speed: 'balanced',
          supportsCoding: true,
          supportsReasoning: true,
          supportsVision: this.supportsVision,
        });
      }
    }

    if (!this.isConfigured(accountId)) {
      return [];
    }

    if (this.cachedModels && Date.now() - this.cachedModels.fetchedAt < MODELS_CACHE_TTL_MS) {
      return this.cachedModels.items;
    }

    // For OpenRouter, keep the curated free-first model list crisp so the selector never floods with 300 paid models
    if (this.id === 'openrouter') {
      this.cachedModels = { items: baseStatic, fetchedAt: Date.now() };
      return baseStatic;
    }

    const baseUrl = this.getBaseUrl();
    const apiKey = this.getApiKey(accountId);
    if (!baseUrl || !apiKey) return baseStatic;

    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      const res = await fetch(`${baseUrl}/models`, {
        headers: {
          Authorization: `Bearer ${apiKey}`,
          ...(this.config.extraHeaders ? this.config.extraHeaders() : {}),
        },
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (res.ok) {
        const json: any = await res.json();
        const remoteList: any[] = Array.isArray(json?.data) ? json.data : [];
        const liveIds = new Set(remoteList.map((m) => String(m?.id || '')));

        const merged: ProviderModelInfo[] = [...baseStatic];
        for (const item of remoteList.slice(0, 10)) {
          const mid = String(item?.id || '').trim();
          if (!mid) continue;
          if (/whisper|embed|tts|moderation|guard|audio/i.test(mid)) continue;
          if (merged.some((m) => m.id === mid)) continue;
          merged.push({
            id: mid,
            name: `${item?.name || mid} (${label})`,
            provider: this.id,
            providerLabel: label,
            speed: /8b|mini|flash|instant|lite/i.test(mid)
              ? 'fast'
              : /r1|reason|think|pro|120b|70b|235b|sonnet|opus/i.test(mid)
              ? 'reasoning'
              : 'balanced',
            supportsVision: /vision|gemini|gpt-4o|claude-3|llama-4|pixtral|gemma-3/i.test(mid),
            supportsReasoning: /r1|reason|think|70b|120b|pro|sonnet|opus|qwen/i.test(mid),
            supportsCoding: true,
          });
        }

        const ordered =
          liveIds.size > 0
            ? [
                ...merged.filter((m) => liveIds.has(m.id)),
                ...merged.filter((m) => !liveIds.has(m.id)),
              ].slice(0, 10)
            : merged.slice(0, 10);

        this.cachedModels = { items: ordered, fetchedAt: Date.now() };
        return ordered;
      }
    } catch {
      // Fallback to curated static model list
    }

    this.cachedModels = { items: baseStatic, fetchedAt: Date.now() };
    return baseStatic;
  }

  private async runSingleStream(
    baseUrl: string,
    apiKey: string,
    model: string,
    params: ProviderStreamParams,
    startedAt: number
  ): Promise<ProviderStreamResult> {
    const timeoutController = new AbortController();
    const timeoutMs = params.reasoningMode === 'thinking' ? 75_000 : 45_000;
    const timeoutId = setTimeout(() => timeoutController.abort(), timeoutMs);

    const onExternalAbort = () => timeoutController.abort();
    if (params.signal) {
      if (params.signal.aborted) {
        clearTimeout(timeoutId);
        throw Object.assign(new Error('Request aborted'), { name: 'AbortError' });
      }
      params.signal.addEventListener('abort', onExternalAbort, { once: true });
    }

    const formattedMessages: Array<{ role: string; content: any }> = [
      { role: 'system', content: params.systemPrompt },
    ];

    const hasImages = Boolean(params.images && params.images.length > 0 && this.supportsVision);
    params.messages.forEach((m, idx) => {
      const isLastUser = idx === params.messages.length - 1 && m.role === 'user';
      if (isLastUser && hasImages && params.images) {
        formattedMessages.push({
          role: 'user',
          content: [
            { type: 'text', text: m.content || 'Analyze the attached image(s).' },
            ...params.images.slice(0, 3).map((img) => ({
              type: 'image_url',
              image_url: {
                url: `data:${img.mimeType || 'image/jpeg'};base64,${img.base64}`,
              },
            })),
          ],
        });
      } else {
        formattedMessages.push({
          role: m.role === 'assistant' ? 'assistant' : 'user',
          content: m.content || '',
        });
      }
    });

    try {
      const response = await fetch(`${baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
          ...(this.config.extraHeaders ? this.config.extraHeaders() : {}),
        },
        signal: timeoutController.signal,
        body: JSON.stringify({
          model,
          messages: formattedMessages,
          stream: true,
          temperature: params.temperature,
          max_tokens: params.maxTokens || 4096,
        }),
      });

      if (!response.ok) {
        const errBody = await response.text().catch(() => '');
        const cleanBody = scrubSecretsFromText(errBody.slice(0, 300), params.accountId);
        const err: any = new Error(
          `${this.name} HTTP ${response.status}: ${cleanBody || response.statusText}`
        );
        err.status = response.status;
        throw err;
      }

      const reader = response.body?.getReader();
      if (!reader) {
        throw new Error(`${this.name} returned an empty stream.`);
      }

      const decoder = new TextDecoder();
      const thinkFilter = new ThinkTagStreamFilter();
      let buffer = '';
      let outputChars = 0;

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const lines = buffer.split('\n');
        buffer = lines.pop() || '';

        for (const rawLine of lines) {
          const line = rawLine.trim();
          if (!line || !line.startsWith('data:')) continue;
          const payload = line.slice(5).trim();
          if (payload === '[DONE]') continue;

          try {
            const parsed = JSON.parse(payload);
            const rawDelta = parsed?.choices?.[0]?.delta?.content;
            if (typeof rawDelta === 'string' && rawDelta.length > 0) {
              const cleanDelta = thinkFilter.push(rawDelta);
              if (cleanDelta) {
                outputChars += cleanDelta.length;
                params.onDelta(cleanDelta);
              }
            }
          } catch {
            // Skip keepalive or malformed partial JSON frames
          }
        }
      }

      const trailing = thinkFilter.flush();
      if (trailing) {
        outputChars += trailing.length;
        params.onDelta(trailing);
      }

      if (outputChars === 0) {
        throw new Error(`${this.name} completed without returning text tokens.`);
      }

      return {
        provider: this.id,
        providerLabel: this.name,
        model,
        outputChars,
        latencyMs: Date.now() - startedAt,
      };
    } catch (err: any) {
      if (params.signal?.aborted) {
        throw Object.assign(new Error('Request aborted'), { name: 'AbortError' });
      }
      if (err?.name === 'AbortError') {
        throw Object.assign(new Error(`${this.name} request timed out after ${timeoutMs}ms`), {
          status: 504,
        });
      }
      throw err;
    } finally {
      clearTimeout(timeoutId);
      if (params.signal) {
        params.signal.removeEventListener('abort', onExternalAbort);
      }
    }
  }

  async streamChat(params: ProviderStreamParams): Promise<ProviderStreamResult> {
    const baseUrl = this.getBaseUrl();
    const apiKey = this.getApiKey(params.accountId);
    if (!baseUrl || !apiKey) {
      throw Object.assign(new Error(`${this.name} is not configured.`), {
        status: 401,
      });
    }

    const startedAt = Date.now();
    const primaryModel = params.model || this.defaultBalancedModel;
    const fallbackModel = this.config.fallbackModel;
    let yielded = false;

    const trackedParams: ProviderStreamParams = {
      ...params,
      onDelta: (chunk) => {
        yielded = true;
        params.onDelta(chunk);
      },
    };

    try {
      return await this.runSingleStream(baseUrl, apiKey, primaryModel, trackedParams, startedAt);
    } catch (err: any) {
      const status = Number(err?.status ?? err?.statusCode ?? 0);
      if (
        !yielded &&
        !params.signal?.aborted &&
        fallbackModel &&
        fallbackModel !== primaryModel &&
        (status === 404 || status === 429 || status === 503)
      ) {
        return await this.runSingleStream(baseUrl, apiKey, fallbackModel, trackedParams, startedAt);
      }
      throw err;
    }
  }
}

/**
 * OpenRouter — Priority #2 OpenAI-Compatible Multi-Model Router (Free-first, zero paid requirement by default).
 * API Base URL: https://openrouter.ai/api/v1
 * Keys: https://openrouter.ai/settings/keys
 */
export function createOpenRouterAdapter(): OpenAICompatibleAdapter {
  return new OpenAICompatibleAdapter({
    id: 'openrouter',
    name: 'OpenRouter',
    role: 'multi-model',
    engineRoleLabel: 'Priority #2 · Multi-Model Free Router',
    optional: false,
    docsUrl: PROVIDER_DOCS_URLS.openrouter,
    baseUrlEnv: 'OPENROUTER_BASE_URL',
    defaultBaseUrl: 'https://openrouter.ai/api/v1',
    apiKeyEnv: 'OPENROUTER_API_KEY',
    authTestPath: '/auth/key',
    fallbackModel: 'openrouter/free',
    verificationErrorHint:
      'OpenRouter key rejected (401/403). Check or regenerate your key at openrouter.ai/settings/keys.',
    supportsVision: true,
    defaultFastModel: 'openrouter/free',
    defaultBalancedModel: 'meta-llama/llama-3.3-70b-instruct:free',
    defaultReasoningModel: 'deepseek/deepseek-r1-0528:free',
    envHint: 'OPENROUTER_API_KEY (Free at openrouter.ai/settings/keys)',
    extraHeaders: () => ({
      'HTTP-Referer': process.env.APP_URL?.trim() || 'https://nova-ai.app',
      'X-Title': 'NOVA AI Assistant',
    }),
    staticModels: [
      {
        id: 'openrouter/free',
        name: 'OpenRouter Free Auto-Router',
        speed: 'fast',
        supportsCoding: true,
        supportsReasoning: true,
        supportsVision: true,
      },
      {
        id: 'meta-llama/llama-3.3-70b-instruct:free',
        name: 'Llama 3.3 70B Instruct Free (OpenRouter)',
        speed: 'balanced',
        supportsCoding: true,
        supportsReasoning: true,
        supportsVision: false,
      },
      {
        id: 'deepseek/deepseek-r1-0528:free',
        name: 'DeepSeek R1 Free (OpenRouter)',
        speed: 'reasoning',
        supportsCoding: true,
        supportsReasoning: true,
        supportsVision: false,
      },
      {
        id: 'google/gemma-3-27b-it:free',
        name: 'Gemma 3 27B Vision Free (OpenRouter)',
        speed: 'balanced',
        supportsCoding: true,
        supportsReasoning: true,
        supportsVision: true,
      },
    ],
  });
}

/**
 * NVIDIA NIM (Optional Only) — Never required; only used if user configures NVIDIA_API_KEY.
 * Keys: https://build.nvidia.com/
 */
export function createNvidiaAdapter(): OpenAICompatibleAdapter {
  return new OpenAICompatibleAdapter({
    id: 'nvidia',
    name: 'NVIDIA NIM',
    role: 'backup',
    engineRoleLabel: 'Optional · DGX Cloud + 90B Vision',
    optional: true,
    docsUrl: PROVIDER_DOCS_URLS.nvidia,
    baseUrlEnv: 'NVIDIA_BASE_URL',
    defaultBaseUrl: 'https://integrate.api.nvidia.com/v1',
    apiKeyEnv: 'NVIDIA_API_KEY',
    fallbackApiKeyEnv: 'NVIDIA_NIM_API_KEY',
    verificationErrorHint:
      'NVIDIA NIM is optional and requires developer account verification + a valid nvapi- key at build.nvidia.com. NOVA works fully without it.',
    supportsVision: true,
    defaultFastModel: 'meta/llama-3.3-70b-instruct',
    defaultBalancedModel: 'meta/llama-3.3-70b-instruct',
    defaultReasoningModel: 'nvidia/nemotron-3-1m-instruct',
    envHint: 'Optional · NVIDIA_API_KEY (build.nvidia.com)',
    staticModels: [
      {
        id: 'meta/llama-3.3-70b-instruct',
        name: 'Llama 3.3 70B (NVIDIA Optional)',
        speed: 'fast',
        supportsCoding: true,
        supportsReasoning: true,
        supportsVision: false,
      },
      {
        id: 'nvidia/nemotron-3-1m-instruct',
        name: 'Nemotron 3 Reasoning (NVIDIA Optional)',
        speed: 'reasoning',
        supportsCoding: true,
        supportsReasoning: true,
        supportsVision: false,
      },
      {
        id: 'meta/llama-3.2-90b-vision-instruct',
        name: 'Llama 3.2 90B Vision (NVIDIA Optional)',
        speed: 'balanced',
        supportsCoding: false,
        supportsReasoning: true,
        supportsVision: true,
      },
    ],
  });
}

/**
 * Mistral AI — Optional Extra Free Experiment Tier + Native Pixtral Vision.
 */
export function createMistralAdapter(): OpenAICompatibleAdapter {
  return new OpenAICompatibleAdapter({
    id: 'mistral',
    name: 'Mistral AI',
    role: 'backup',
    engineRoleLabel: 'Priority #2 · Free Chat + Pixtral Vision',
    optional: false,
    docsUrl: PROVIDER_DOCS_URLS.mistral,
    baseUrlEnv: 'MISTRAL_BASE_URL',
    defaultBaseUrl: 'https://api.mistral.ai/v1',
    apiKeyEnv: 'MISTRAL_API_KEY',
    supportsVision: true,
    defaultFastModel: 'mistral-small-latest',
    defaultBalancedModel: 'mistral-small-latest',
    defaultReasoningModel: 'mistral-small-latest',
    envHint: 'MISTRAL_API_KEY (console.mistral.ai/api-keys)',
    staticModels: [
      {
        id: 'mistral-small-latest',
        name: 'Mistral Small Latest (Free + Vision)',
        speed: 'balanced',
        supportsCoding: true,
        supportsReasoning: true,
        supportsVision: true,
      },
      {
        id: 'pixtral-12b-2409',
        name: 'Pixtral 12B Vision (Mistral Free)',
        speed: 'fast',
        supportsCoding: false,
        supportsReasoning: false,
        supportsVision: true,
      },
    ],
  });
}
