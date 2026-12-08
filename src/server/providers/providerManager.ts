import {
  type ProviderAdapter,
  type ProviderConnectionTestResult,
  type ProviderHealthSnapshot,
  type ProviderHealthStatus,
  type ProviderId,
  type ProviderModelInfo,
  type ProviderStreamParams,
  type ProviderStreamResult,
  type ReasoningMode,
  classifyProviderError,
} from './types.ts';
import { GroqProviderAdapter } from './groqAdapter.ts';
import { GeminiProviderAdapter } from './geminiAdapter.ts';
import { PollinationsProviderAdapter } from './pollinationsAdapter.ts';
import { createMistralAdapter } from './openaiCompatibleAdapter.ts';
import {
  PROVIDER_DOCS_URLS,
  getUserProviderKeyMeta,
  scrubSecretsFromText,
} from './providerKeyStore.ts';

interface ProviderHealthState {
  activeRequests: number;
  verified: boolean;
  lastVerifiedAt: number | null;
  lastTestFailed: boolean;
  lastTestMessage: string | null;
  lastLatencyMs: number | null;
  lastSuccessAt: number | null;
  cooldownUntil: number | null;
  consecutiveFailures: number;
  totalRequests: number;
  totalFailures: number;
  failoverWins: number;
  lastError: string | null;
  lastErrorKind: string | null;
}

export interface ExecutionCandidate {
  provider: ProviderId;
  model: string;
}

export interface ExecuteStreamRequest {
  candidates: ExecutionCandidate[];
  systemPrompt: string;
  messages: ProviderStreamParams['messages'];
  images?: ProviderStreamParams['images'];
  reasoningMode: ReasoningMode;
  temperature: number;
  maxTokens?: number;
  accountId?: string | null;
  signal?: AbortSignal;
  onStatus?: (message: string) => void;
  onProviderSelected?: (info: {
    provider: ProviderId;
    providerLabel: string;
    model: string;
    switchedFrom?: ProviderId;
    switchedFromLabel?: string;
    reason?: string;
  }) => void;
  onDelta: (chunk: string) => void;
}

export interface ExecuteStreamOutcome extends ProviderStreamResult {
  switchedFrom?: ProviderId;
  switchReason?: string;
}

export class AIProviderManager {
  private readonly adapters: Map<ProviderId, ProviderAdapter>;
  private readonly health: Map<ProviderId, ProviderHealthState>;
  private readonly sleepFn: (ms: number) => Promise<void>;

  constructor(
    adapters?: ProviderAdapter[],
    sleepFn: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms))
  ) {
    this.adapters = new Map();
    this.health = new Map();
    this.sleepFn = sleepFn;

    // Automatic Free Multi-Engine Priority:
    // 1. Google Gemini (Priority #1 — Primary Intelligence, Multimodal Vision, PDF & Grounding)
    // 2. Groq (Priority #2 — Ultra-Fast Responses & Voice)
    // 3. Mistral AI (Priority #3 — Reliable Fallback Chat & Pixtral Vision)
    // 4. Pollinations AI (Priority #4 — Zero-Key Free Unlimited Fallback)
    const list = adapters || [
      new GeminiProviderAdapter(),
      new GroqProviderAdapter(),
      createMistralAdapter(),
      new PollinationsProviderAdapter(),
    ];

    for (const adapter of list) {
      this.adapters.set(adapter.id, adapter);
      this.health.set(adapter.id, this.createInitialState());
    }
  }

  private createInitialState(): ProviderHealthState {
    return {
      activeRequests: 0,
      verified: false,
      lastVerifiedAt: null,
      lastTestFailed: false,
      lastTestMessage: null,
      lastLatencyMs: null,
      lastSuccessAt: null,
      cooldownUntil: null,
      consecutiveFailures: 0,
      totalRequests: 0,
      totalFailures: 0,
      failoverWins: 0,
      lastError: null,
      lastErrorKind: null,
    };
  }

  getAdapter(id: ProviderId): ProviderAdapter | undefined {
    return this.adapters.get(id);
  }

  getAllAdapters(): ProviderAdapter[] {
    return Array.from(this.adapters.values());
  }

  /**
   * Resets verification & cooldown state whenever a user saves or removes an API key,
   * ensuring NOVA never falsely reports a provider as Connected until a live test succeeds.
   */
  invalidateProviderState(id: ProviderId): void {
    const state = this.health.get(id);
    if (!state) return;
    state.verified = false;
    state.lastVerifiedAt = null;
    state.lastTestFailed = false;
    state.lastTestMessage = null;
    state.lastLatencyMs = null;
    state.cooldownUntil = null;
    state.consecutiveFailures = 0;
    state.lastError = null;
    state.lastErrorKind = null;
  }

  isProviderHealthy(id: ProviderId, now = Date.now(), accountId?: string | null): boolean {
    const adapter = this.adapters.get(id);
    const state = this.health.get(id);
    if (!adapter || !state) return false;
    if (!adapter.isConfigured(accountId)) return false;
    if (state.cooldownUntil && now < state.cooldownUntil) {
      return false;
    }
    if (state.cooldownUntil && now >= state.cooldownUntil) {
      state.cooldownUntil = null;
      state.lastErrorKind = null;
    }
    return true;
  }

  private computeStatus(
    adapter: ProviderAdapter,
    state: ProviderHealthState,
    configured: boolean,
    now = Date.now()
  ): ProviderHealthStatus {
    if (!configured) return 'not_configured';
    if (state.cooldownUntil && now < state.cooldownUntil) {
      return state.lastErrorKind === 'rate_limit' ? 'rate_limited' : 'unavailable';
    }
    if (state.activeRequests > 0) return 'busy';
    if (state.lastTestFailed && !state.verified) {
      return state.lastErrorKind === 'rate_limit' ? 'rate_limited' : 'failed';
    }
    // STRICT RULE: Never display an engine as Active unless its API connection has been successfully verified
    if (state.verified && state.lastVerifiedAt) {
      return 'active';
    }
    return 'configured_untested';
  }

  getHealthSnapshots(accountId?: string | null, now = Date.now()): ProviderHealthSnapshot[] {
    return this.getAllAdapters().map((adapter) => {
      const state = this.health.get(adapter.id)!;
      if (state.cooldownUntil && now >= state.cooldownUntil) {
        state.cooldownUntil = null;
        state.lastErrorKind = null;
      }

      const configured = adapter.isConfigured(accountId);
      const userKeyMeta = getUserProviderKeyMeta(adapter.id, accountId);
      const hasEnv = adapter.hasEnvKey ? adapter.hasEnvKey() : configured && !userKeyMeta.hasUserKey;
      const keySource: 'user' | 'env' | 'none' = userKeyMeta.hasUserKey
        ? 'user'
        : hasEnv
        ? 'env'
        : 'none';

      if (!configured && (state.verified || state.lastTestFailed)) {
        state.verified = false;
        state.lastVerifiedAt = null;
        state.lastTestFailed = false;
        state.lastTestMessage = null;
      }

      const engineRoleLabel =
        adapter.engineRoleLabel ||
        (adapter.role === 'primary'
          ? 'Primary Text'
          : adapter.role === 'primary_vision'
          ? 'Primary Vision'
          : adapter.role === 'multi-model'
          ? 'Multi-Model Router'
          : 'Fallback Engine');

      return {
        id: adapter.id,
        name: adapter.name,
        role: adapter.role,
        engineRoleLabel,
        optional: Boolean(adapter.optional),
        configured,
        verified: configured && state.verified,
        status: this.computeStatus(adapter, state, configured, now),
        keySource,
        hasUserKey: userKeyMeta.hasUserKey,
        maskedKey: userKeyMeta.maskedKey,
        docsUrl: adapter.docsUrl || PROVIDER_DOCS_URLS[adapter.id],
        activeRequests: state.activeRequests,
        lastLatencyMs: state.lastLatencyMs,
        lastSuccessAt: state.lastSuccessAt,
        lastVerifiedAt: state.lastVerifiedAt,
        lastTestMessage: state.lastTestMessage,
        cooldownUntil: state.cooldownUntil,
        consecutiveFailures: state.consecutiveFailures,
        totalRequests: state.totalRequests,
        totalFailures: state.totalFailures,
        failoverWins: state.failoverWins,
        lastError: state.lastError,
        supportsVision: adapter.supportsVision,
        defaultFastModel: adapter.defaultFastModel,
        defaultBalancedModel: adapter.defaultBalancedModel,
        defaultReasoningModel: adapter.defaultReasoningModel,
        envHint: adapter.envHint,
      };
    });
  }

  /**
   * Executes a real server-side API connection test for a single provider.
   * When `overrideApiKey` is supplied, probes that key cleanly WITHOUT mutating saved state.
   * Only marks the provider as `active` (verified) if the live API probe succeeds.
   */
  async testProvider(
    id: ProviderId,
    accountId?: string | null,
    overrideApiKey?: string
  ): Promise<ProviderConnectionTestResult> {
    const adapter = this.adapters.get(id);
    const state = this.health.get(id);
    const testedAt = Date.now();
    const isDryRunKey = Boolean(overrideApiKey && overrideApiKey.trim().length > 0);

    if (!adapter || !state) {
      return {
        provider: id,
        ok: false,
        status: 'failed',
        latencyMs: null,
        detail: `Unknown provider: ${id}`,
        testedAt,
      };
    }

    if (!isDryRunKey && !adapter.isConfigured(accountId)) {
      state.verified = false;
      state.lastVerifiedAt = null;
      state.lastTestFailed = false;
      state.lastTestMessage = adapter.optional
        ? `${adapter.name} is optional and not configured.`
        : `${adapter.name} is not configured on the server.`;
      return {
        provider: id,
        ok: false,
        status: 'not_configured',
        latencyMs: null,
        detail: state.lastTestMessage,
        testedAt,
      };
    }

    if (!adapter.testConnection) {
      return {
        provider: id,
        ok: false,
        status: 'configured_untested',
        latencyMs: null,
        detail: 'Connection test not implemented for this provider.',
        testedAt,
      };
    }

    const res = await adapter.testConnection(accountId, overrideApiKey);
    const detail = scrubSecretsFromText(
      res.detail || (res.ok ? 'Connected' : 'Connection test failed'),
      accountId
    );

    if (res.ok) {
      if (!isDryRunKey) {
        state.verified = true;
        state.lastVerifiedAt = Date.now();
        state.lastSuccessAt = state.lastVerifiedAt;
        state.lastTestFailed = false;
        state.lastTestMessage = detail;
        state.lastLatencyMs = res.latencyMs;
        state.consecutiveFailures = 0;
        state.cooldownUntil = null;
        state.lastError = null;
        state.lastErrorKind = null;
      }

      return {
        provider: id,
        ok: true,
        status: 'active',
        latencyMs: res.latencyMs,
        detail,
        httpStatus: res.httpStatus,
        testedAt: Date.now(),
      };
    }

    const isRateLimit = res.httpStatus === 429 || /rate[_ ]?limit|429/i.test(detail);
    if (!isDryRunKey) {
      state.verified = false;
      state.lastVerifiedAt = null;
      state.lastTestFailed = true;
      state.lastTestMessage = detail;
      state.lastLatencyMs = res.latencyMs;
      state.lastError = detail.slice(0, 220);
      state.lastErrorKind = isRateLimit ? 'rate_limit' : 'auth';
    }

    return {
      provider: id,
      ok: false,
      status: isRateLimit ? 'rate_limited' : 'failed',
      latencyMs: res.latencyMs,
      detail,
      httpStatus: res.httpStatus,
      testedAt: Date.now(),
    };
  }

  async listAllModels(accountId?: string | null): Promise<ProviderModelInfo[]> {
    const results = await Promise.all(
      this.getAllAdapters().map(async (adapter) => {
        if (!adapter.isConfigured(accountId)) return [];
        try {
          return await adapter.listModels(accountId);
        } catch {
          return [];
        }
      })
    );
    return results.flat();
  }

  private recordSuccess(id: ProviderId, latencyMs: number, wasFailover: boolean) {
    const state = this.health.get(id);
    if (!state) return;
    const now = Date.now();
    state.verified = true;
    state.lastVerifiedAt = now;
    state.lastTestFailed = false;
    state.lastLatencyMs = latencyMs;
    state.lastSuccessAt = now;
    state.consecutiveFailures = 0;
    state.cooldownUntil = null;
    state.lastError = null;
    state.lastErrorKind = null;
    if (wasFailover) {
      state.failoverWins += 1;
    }
  }

  private recordFailure(id: ProviderId, err: any, accountId?: string | null) {
    const state = this.health.get(id);
    if (!state) return;
    const classified = classifyProviderError(err);
    if (classified.kind === 'aborted') return;

    state.consecutiveFailures += 1;
    state.totalFailures += 1;
    state.lastError = scrubSecretsFromText(classified.message, accountId).slice(0, 220);
    state.lastErrorKind = classified.kind;

    // Exponential backoff cooldown capped at 3 minutes
    const multiplier = Math.min(4, Math.pow(2, state.consecutiveFailures - 1));
    const cooldown = Math.min(180_000, classified.cooldownMs * multiplier);
    if (cooldown > 0) {
      state.cooldownUntil = Date.now() + cooldown;
    }
  }

  recordExternalFailure(id: ProviderId, err: any, accountId?: string | null): void {
    this.recordFailure(id, err, accountId);
  }

  /**
   * Executes a single streaming chat request with intelligent multi-provider failover.
   * Priority: Groq -> Google Gemini -> Mistral AI -> Pollinations AI.
   * Never blocks on unconfigured or rate-limited providers.
   */
  async executeStream(req: ExecuteStreamRequest): Promise<ExecuteStreamOutcome> {
    const now = Date.now();
    const hasImages = Boolean(req.images && req.images.length > 0);

    const seen = new Set<ProviderId>();
    const eligible: ExecutionCandidate[] = [];
    for (const cand of req.candidates) {
      if (seen.has(cand.provider)) continue;
      const adapter = this.adapters.get(cand.provider);
      if (!adapter || !adapter.isConfigured(req.accountId)) continue;
      if (hasImages && !adapter.supportsVision) continue;
      seen.add(cand.provider);
      eligible.push(cand);
    }

    if (eligible.length === 0) {
      throw new Error(
        hasImages
          ? 'No vision-capable AI provider is currently available (Groq, Google Gemini, or Mistral AI).'
          : 'No AI provider is currently available. Please try again in a moment.'
      );
    }

    const healthyCandidates = eligible.filter((c) =>
      this.isProviderHealthy(c.provider, now, req.accountId)
    );
    const cooledCandidates = eligible.filter(
      (c) => !this.isProviderHealthy(c.provider, now, req.accountId)
    );
    const orderedPlan = [...healthyCandidates, ...cooledCandidates];

    const primaryPlanned = orderedPlan[0];
    let hasYieldedAnyToken = false;
    let firstFailureProvider: ProviderId | undefined;
    let firstFailureLabel: string | undefined;
    let firstFailureReason: string | undefined;
    let lastError: any = null;

    for (let i = 0; i < orderedPlan.length; i++) {
      const candidate = orderedPlan[i];
      const adapter = this.adapters.get(candidate.provider)!;
      const state = this.health.get(candidate.provider)!;

      if (req.signal?.aborted) {
        throw Object.assign(new Error('Request cancelled by user.'), { name: 'AbortError' });
      }

      const isFailover = i > 0;
      const maxAttemptsForProvider = i === 0 && orderedPlan.length === 1 ? 2 : 1;

      for (let attempt = 0; attempt < maxAttemptsForProvider; attempt++) {
        if (attempt > 0) {
          const backoffMs = 450 * Math.pow(2, attempt - 1);
          await this.sleepFn(backoffMs);
        }

        req.onStatus?.(
          isFailover
            ? 'Switching backup engine...'
            : req.reasoningMode === 'pro'
            ? 'NOVA 2.1 Pro analyzing...'
            : req.reasoningMode === 'thinking'
            ? 'Thinking deeply...'
            : req.reasoningMode === 'emotional'
            ? 'Connecting emotionally...'
            : req.reasoningMode === 'fast'
            ? 'Answering fast...'
            : 'Preparing answer...'
        );

        state.activeRequests += 1;
        state.totalRequests += 1;

        try {
          let announcedProvider = false;
          const result = await adapter.streamChat({
            model: candidate.model,
            systemPrompt: req.systemPrompt,
            messages: req.messages,
            images: req.images,
            reasoningMode: req.reasoningMode,
            temperature: req.temperature,
            maxTokens: req.maxTokens,
            accountId: req.accountId,
            signal: req.signal,
            onDelta: (chunk) => {
              if (!announcedProvider) {
                announcedProvider = true;
                req.onProviderSelected?.({
                  provider: adapter.id,
                  providerLabel: adapter.name,
                  model: candidate.model,
                  ...(isFailover && firstFailureProvider
                    ? {
                        switchedFrom: firstFailureProvider,
                        switchedFromLabel: firstFailureLabel,
                        reason: firstFailureReason,
                      }
                    : {}),
                });
                req.onStatus?.('Writing...');
              }
              hasYieldedAnyToken = true;
              req.onDelta(chunk);
            },
          });

          this.recordSuccess(adapter.id, result.latencyMs, isFailover);

          return {
            ...result,
            ...(isFailover && firstFailureProvider
              ? {
                  switchedFrom: firstFailureProvider,
                  switchReason: firstFailureReason,
                }
              : {}),
          };
        } catch (err: any) {
          lastError = err;
          const classified = classifyProviderError(err);

          if (classified.kind === 'aborted') {
            throw err;
          }

          this.recordFailure(adapter.id, err, req.accountId);
          const safeLogMsg = scrubSecretsFromText(classified.message, req.accountId).slice(0, 140);
          const hasNextCandidate = i + 1 < orderedPlan.length;
          if (hasNextCandidate) {
            console.info(
              `[AIProviderManager] ${adapter.name} (${candidate.model}) unavailable [${classified.kind}] — failing over to next provider: ${safeLogMsg}`
            );
          } else {
            console.warn(
              `[AIProviderManager] ${adapter.name} (${candidate.model}) failed [${classified.kind}]: ${safeLogMsg}`
            );
          }

          if (hasYieldedAnyToken) {
            throw Object.assign(
              new Error(
                `Stream interrupted by ${adapter.name}. Partial reply preserved without duplicating output.`
              ),
              { partialPreserved: true }
            );
          }

          if (!firstFailureProvider && candidate.provider === primaryPlanned.provider) {
            firstFailureProvider = adapter.id;
            firstFailureLabel = adapter.name;
            firstFailureReason =
              classified.kind === 'rate_limit'
                ? 'rate limited'
                : classified.kind === 'timeout'
                ? 'timed out'
                : classified.kind === 'model_unavailable'
                ? 'model unavailable'
                : classified.kind === 'auth'
                ? 'authentication failed'
                : 'temporarily unavailable';
          }

          if (attempt + 1 < maxAttemptsForProvider && classified.retryable) {
            continue;
          }
          break;
        } finally {
          state.activeRequests = Math.max(0, state.activeRequests - 1);
        }
      }
    }

    if (lastError?.message) {
      lastError.message = scrubSecretsFromText(lastError.message, req.accountId);
    }
    throw lastError || new Error('All configured AI providers failed to respond.');
  }
}

export const providerManager = new AIProviderManager();
