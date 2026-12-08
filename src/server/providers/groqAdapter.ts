import {
  getGroqClientsForAccount,
  createEphemeralGroqClient,
  hasEnvGroqKey,
  getWorkingGroqModel,
  fetchAvailableModels,
  GROQ_FALLBACK_CANDIDATES,
} from '../groq.ts';
import {
  type ProviderAdapter,
  type ProviderModelInfo,
  type ProviderStreamParams,
  type ProviderStreamResult,
  extractCleanErrorMessage,
} from './types.ts';
import { PROVIDER_DOCS_URLS, scrubSecretsFromText } from './providerKeyStore.ts';
import { ThinkTagStreamFilter } from './thinkFilter.ts';

const GROQ_VISION_MODEL_CANDIDATES = [
  'qwen/qwen3.8-27b',
];

const groqModelCooldowns = new Map<string, number>();

export function parseGroqRetryCooldownMs(err: any): number {
  const msg = String(err?.message || err || '');
  const retryAfterSec = Number(err?.headers?.get?.('retry-after') ?? err?.headers?.['retry-after']);
  if (Number.isFinite(retryAfterSec) && retryAfterSec > 0) {
    return Math.min(30 * 60_000, Math.max(15_000, Math.ceil(retryAfterSec * 1000)));
  }

  // Match Groq messages like "Please try again in 14m22.5s", "in 2h5m", or "in 18.4s"
  const durationMatch =
    /try again in\s*(?:(\d+)h)?\s*(?:(\d+)m)?\s*(?:(\d+(?:\.\d+)?)s)?/i.exec(msg);
  if (durationMatch && (durationMatch[1] || durationMatch[2] || durationMatch[3])) {
    const hours = Number(durationMatch[1] || 0);
    const mins = Number(durationMatch[2] || 0);
    const secs = Number(durationMatch[3] || 0);
    const totalMs = Math.ceil((hours * 3600 + mins * 60 + secs) * 1000);
    if (totalMs > 0) {
      return Math.min(30 * 60_000, Math.max(15_000, totalMs));
    }
  }

  if (/tokens per day|requests per day|\bTPD\b|\bRPD\b/i.test(msg)) {
    return 15 * 60_000;
  }
  return 60_000;
}

export function markGroqModelRateLimited(modelId: string, err: any, now = Date.now()): number {
  const cooldownMs = parseGroqRetryCooldownMs(err);
  groqModelCooldowns.set(modelId, now + cooldownMs);
  return cooldownMs;
}

export function isGroqModelInCooldown(modelId: string, now = Date.now()): boolean {
  const until = groqModelCooldowns.get(modelId);
  if (!until) return false;
  if (now >= until) {
    groqModelCooldowns.delete(modelId);
    return false;
  }
  return true;
}

export function clearGroqModelCooldowns(): void {
  groqModelCooldowns.clear();
}

function isGroqVisionModel(modelId: string): boolean {
  return /qwen3\.8|llama-4-scout|llama-4-maverick|vision/i.test(modelId);
}

export class GroqProviderAdapter implements ProviderAdapter {
  readonly id = 'groq' as const;
  readonly name = 'Groq';
  readonly role = 'backup' as const;
  readonly engineRoleLabel = 'Priority #2 · Ultra-Fast Engine & Voice';
  readonly optional = false;
  readonly docsUrl = PROVIDER_DOCS_URLS.groq;
  readonly supportsVision = true;
  readonly defaultFastModel = 'openai/gpt-oss-20b';
  readonly defaultBalancedModel = 'openai/gpt-oss-120b';
  readonly defaultReasoningModel = 'openai/gpt-oss-120b';
  readonly envHint = 'GROQ_API_KEY (Free at console.groq.com/keys)';

  isConfigured(accountId?: string | null): boolean {
    return getGroqClientsForAccount(accountId ?? undefined).length > 0;
  }

  hasEnvKey(): boolean {
    return hasEnvGroqKey();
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
    const trimmedOverride = overrideApiKey?.trim();
    const client = trimmedOverride
      ? createEphemeralGroqClient(trimmedOverride)
      : getGroqClientsForAccount(accountId ?? undefined)[0];
    if (!client) {
      return {
        ok: false,
        latencyMs: 0,
        detail: 'GROQ_API_KEY is not configured. Add a free key from console.groq.com/keys.',
        httpStatus: 401,
      };
    }

    const probeModels = ['qwen/qwen3.8-27b', 'openai/gpt-oss-20b', 'openai/gpt-oss-120b'];
    let lastErr: any = null;

    for (const probeModel of probeModels) {
      try {
        const res = await Promise.race([
          client.chat.completions.create({
            model: probeModel,
            messages: [{ role: 'user', content: 'Reply OK' }],
            max_completion_tokens: 16,
          }),
          new Promise<never>((_, reject) =>
            setTimeout(
              () => reject(Object.assign(new Error('Groq API connection timed out (6s).'), { status: 504 })),
              6_000
            )
          ),
        ]);
        const latencyMs = Date.now() - startedAt;
        const okContent = String(res?.choices?.[0]?.message?.content || '').trim();
        if (okContent.length > 0 || res?.choices?.length) {
          return {
            ok: true,
            latencyMs,
            detail: `Working (${probeModel} ready)`,
            httpStatus: 200,
          };
        }
      } catch (err: any) {
        lastErr = err;
        const status = Number(err?.status ?? err?.statusCode ?? 0);
        if (status === 401 || status === 403) break;
      }
    }

    const status = Number(lastErr?.status ?? lastErr?.statusCode ?? 0) || undefined;
    const clean = scrubSecretsFromText(
      extractCleanErrorMessage(lastErr?.message || 'Groq connection test failed'),
      accountId
    );
    return {
      ok: false,
      latencyMs: Date.now() - startedAt,
      detail:
        status === 401 || status === 403
          ? 'Invalid Groq API key (401).'
          : clean.slice(0, 140),
      httpStatus: status,
    };
  }

  async listModels(accountId?: string | null): Promise<ProviderModelInfo[]> {
    if (!this.isConfigured(accountId)) return [];
    const raw = await fetchAvailableModels();
    return raw
      .filter((m) => m.provider !== 'gemini' && !m.id.startsWith('gemini-'))
      .map((m) => ({
        id: m.id,
        name: m.name,
        provider: 'groq' as const,
        providerLabel: this.name,
        speed:
          m.id.includes('8b') || m.id.includes('20b') || m.id.includes('instant')
            ? ('fast' as const)
            : m.id.includes('120b') || m.id.includes('r1') || m.id.includes('qwen')
            ? ('reasoning' as const)
            : ('balanced' as const),
        supportsVision: isGroqVisionModel(m.id),
        supportsReasoning: m.id.includes('120b') || m.id.includes('70b') || m.id.includes('r1') || m.id.includes('qwen'),
        supportsCoding: true,
      }));
  }

  async streamChat(params: ProviderStreamParams): Promise<ProviderStreamResult> {
    const clients = getGroqClientsForAccount(params.accountId ?? undefined);
    if (clients.length === 0) {
      throw Object.assign(new Error('GROQ_API_KEY is not configured on the server.'), {
        status: 401,
      });
    }

    if (params.signal?.aborted) {
      throw Object.assign(new Error('Request aborted'), { name: 'AbortError' });
    }

    const startedAt = Date.now();
    const hasImages = Boolean(params.images && params.images.length > 0);

    let allCandidates: string[];
    if (hasImages) {
      const requestedVision =
        params.model && isGroqVisionModel(params.model)
          ? params.model
          : GROQ_VISION_MODEL_CANDIDATES[0];
      allCandidates = [
        requestedVision,
        ...GROQ_VISION_MODEL_CANDIDATES.filter((c) => c !== requestedVision),
      ];
    } else {
      const requestedModel =
        params.model && !params.model.startsWith('gemini-')
          ? params.model
          : params.reasoningMode === 'fast'
          ? this.defaultFastModel
          : params.reasoningMode === 'thinking'
          ? this.defaultReasoningModel
          : this.defaultBalancedModel;

      const primaryModel = await getWorkingGroqModel(clients[0], requestedModel);
      allCandidates = Array.from(
        new Set([primaryModel, ...GROQ_FALLBACK_CANDIDATES.filter((c) => c !== primaryModel)])
      );
    }

    // Skip Groq models currently in 429 TPD/TPM cooldown so we never hammer exhausted models
    const now = Date.now();
    const candidateModels = allCandidates.filter((m) => !isGroqModelInCooldown(m, now));
    if (candidateModels.length === 0) {
      throw Object.assign(
        new Error('Groq models are temporarily rate limited — failing over to next AI engine.'),
        { status: 429 }
      );
    }

    // Build standard text or multimodal image_url payload (Groq supports up to 3 images per request)
    // For multimodal vision requests, fold compact system guidance into the user prompt so
    // vision models that disallow separate `system` role alongside `image_url` always succeed!
    const groqMessages: any[] = hasImages
      ? []
      : [{ role: 'system' as const, content: params.systemPrompt }];

    params.messages.forEach((m, idx) => {
      const isLastUser = idx === params.messages.length - 1 && m.role === 'user';
      if (isLastUser && hasImages && params.images) {
        const visionGuidance =
          'You are NOVA, a helpful, sharp personal AI assistant. Carefully inspect every detail, text, numbers, UI elements, diagrams, and context in the attached image(s), and answer the user directly in their language.\n\nUser question: ';
        groqMessages.push({
          role: 'user' as const,
          content: [
            {
              type: 'text',
              text: `${visionGuidance}${m.content || 'Analyze this image carefully and describe everything important in detail.'}`,
            },
            ...params.images.slice(0, 3).map((img) => ({
              type: 'image_url',
              image_url: {
                url: `data:${img.mimeType || 'image/jpeg'};base64,${img.base64}`,
              },
            })),
          ],
        });
      } else {
        groqMessages.push({
          role: (m.role === 'assistant' ? 'assistant' : 'user') as 'user' | 'assistant',
          content: m.content || '',
        });
      }
    });

    let lastErr: any = null;
    let firstRealErr: any = null;

    for (let modelIdx = 0; modelIdx < candidateModels.length; modelIdx++) {
      const activeModel = candidateModels[modelIdx];
      const hasNextModel = modelIdx + 1 < candidateModels.length;

      for (let clientIdx = 0; clientIdx < clients.length; clientIdx++) {
        const client = clients[clientIdx];
        if (params.signal?.aborted) {
          throw Object.assign(new Error('Request aborted'), { name: 'AbortError' });
        }

        let yieldedForAttempt = false;
        try {
          const stream = await client.chat.completions.create(
            {
              model: activeModel,
              messages: groqMessages,
              stream: true,
              temperature: params.temperature,
              max_completion_tokens: params.maxTokens || (hasImages ? 4096 : 8192),
            },
            {
              signal: params.signal,
            }
          );

          const thinkFilter = new ThinkTagStreamFilter();
          let outputChars = 0;

          for await (const chunk of stream) {
            if (params.signal?.aborted) {
              throw Object.assign(new Error('Request aborted'), { name: 'AbortError' });
            }
            const rawDelta = chunk.choices?.[0]?.delta?.content || '';
            if (rawDelta) {
              const clean = thinkFilter.push(rawDelta);
              if (clean) {
                yieldedForAttempt = true;
                outputChars += clean.length;
                params.onDelta(clean);
              }
            }
          }

          const trailing = thinkFilter.flush();
          if (trailing) {
            yieldedForAttempt = true;
            outputChars += trailing.length;
            params.onDelta(trailing);
          }

          if (outputChars === 0) {
            groqModelCooldowns.set(activeModel, Date.now() + 3 * 60_000);
            throw Object.assign(new Error(`Groq (${activeModel}) returned empty response.`), { status: 503 });
          }

          return {
            provider: 'groq',
            providerLabel: this.name,
            model: activeModel,
            outputChars,
            latencyMs: Date.now() - startedAt,
          };
        } catch (err: any) {
          lastErr = err;
          if (!firstRealErr) firstRealErr = err;
          const status = Number(err?.status ?? err?.statusCode ?? 0);
          const isRateLimit =
            status === 429 ||
            /rate[_ ]?limit|tokens per (day|minute)|requests per (day|minute)|\bTPD\b|\bTPM\b/i.test(
              String(err?.message || '')
            );

          // CRITICAL: If tokens were already yielded to the caller, NEVER retry or switch models
          if (yieldedForAttempt || params.signal?.aborted) {
            throw err;
          }

          // Rate limit on this pool slot -> try next key slot if available
          if (isRateLimit && clientIdx + 1 < clients.length) {
            continue;
          }

          // Put rate-limited Groq model into smart cooldown so future requests skip it immediately
          if (isRateLimit) {
            const cooldownMs = markGroqModelRateLimited(activeModel, err);
            console.info(
              `[GroqAdapter] ${activeModel} reached rate limit (429); cooled down for ${Math.round(
                cooldownMs / 1000
              )}s${hasNextModel ? ` and switching to ${candidateModels[modelIdx + 1]}` : ' — failing over to next AI engine'}.`
            );
            break;
          }

          // If Groq reports 404 / decommissioned / no access on this model, cool it down for 30 minutes
          // so subsequent requests skip it immediately without repeating 404 failures.
          const isModelNotFound =
            status === 404 ||
            /does not exist|decommissioned|not found|do not have access/i.test(
              String(err?.message || '')
            );
          if (isModelNotFound) {
            groqModelCooldowns.set(activeModel, Date.now() + 30 * 60_000);
          }

          if (hasNextModel) {
            console.info(
              `[GroqAdapter] ${activeModel} unavailable (${status || 'err'}); switching to ${
                candidateModels[modelIdx + 1]
              }.`
            );
          } else {
            console.warn(
              `[GroqAdapter] Model ${activeModel} failed (${status || 'err'}):`,
              scrubSecretsFromText(extractCleanErrorMessage(err?.message || String(err)), params.accountId).slice(0, 180)
            );
          }

          // Transient 404/413/5xx/overloaded on this Groq model -> try next Groq candidate model before leaving Groq
          if (
            isModelNotFound ||
            status === 413 ||
            status >= 500 ||
            /model|decommissioned|access|overloaded|capacity|unavailable|too large/i.test(
              String(err?.message || '')
            )
          ) {
            break;
          }
          throw err;
        }
      }
    }

    throw firstRealErr || lastErr || new Error('All Groq model candidates failed.');
  }
}
