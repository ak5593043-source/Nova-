export type ProviderId =
  | 'groq'
  | 'pollinations'
  | 'nvidia'
  | 'mistral'
  | 'gemini'
  | 'openrouter'
  | 'sambanova';

export type ProviderHealthStatus =
  | 'active'
  | 'configured_untested'
  | 'busy'
  | 'rate_limited'
  | 'failed'
  | 'unavailable'
  | 'not_configured';

export interface ProviderConnectionTestResult {
  provider: ProviderId;
  ok: boolean;
  status: ProviderHealthStatus;
  latencyMs: number | null;
  detail: string;
  httpStatus?: number;
  testedAt: number;
}

export type ReasoningMode = 'fast' | 'balanced' | 'thinking' | 'emotional' | 'pro';

export type RoutingMode = 'auto' | 'manual';

export type RouteTaskCategory =
  | 'simple'
  | 'complex'
  | 'math_science'
  | 'coding'
  | 'vision'
  | 'image_gen';

export interface ProviderModelInfo {
  id: string;
  name: string;
  provider: ProviderId;
  providerLabel: string;
  speed: 'fast' | 'balanced' | 'reasoning';
  supportsVision?: boolean;
  supportsReasoning?: boolean;
  supportsCoding?: boolean;
  contextWindow?: number;
}

export interface UnifiedChatMessage {
  role: 'user' | 'assistant' | 'system';
  content: string;
}

export interface UnifiedImageInput {
  mimeType: string;
  base64: string;
  name?: string;
}

export interface ProviderStreamParams {
  model: string;
  systemPrompt: string;
  messages: UnifiedChatMessage[];
  images?: UnifiedImageInput[];
  reasoningMode: ReasoningMode;
  temperature: number;
  maxTokens?: number;
  accountId?: string | null;
  signal?: AbortSignal;
  onDelta: (chunk: string) => void;
}

export interface ProviderStreamResult {
  provider: ProviderId;
  providerLabel: string;
  model: string;
  outputChars: number;
  latencyMs: number;
}

export interface ProviderHealthSnapshot {
  id: ProviderId;
  name: string;
  role: 'primary' | 'primary_vision' | 'backup' | 'multi-model';
  engineRoleLabel: string;
  optional?: boolean;
  configured: boolean;
  verified: boolean;
  status: ProviderHealthStatus;
  keySource?: 'user' | 'env' | 'none';
  hasUserKey?: boolean;
  maskedKey?: string | null;
  docsUrl?: string;
  activeRequests: number;
  lastLatencyMs: number | null;
  lastSuccessAt: number | null;
  lastVerifiedAt: number | null;
  lastTestMessage: string | null;
  cooldownUntil: number | null;
  consecutiveFailures: number;
  totalRequests: number;
  totalFailures: number;
  failoverWins: number;
  lastError: string | null;
  supportsVision: boolean;
  defaultFastModel: string;
  defaultBalancedModel: string;
  defaultReasoningModel: string;
  envHint: string;
}

export interface ProviderAdapter {
  readonly id: ProviderId;
  readonly name: string;
  readonly role: 'primary' | 'primary_vision' | 'backup' | 'multi-model';
  readonly engineRoleLabel?: string;
  readonly optional?: boolean;
  readonly docsUrl?: string;
  readonly supportsVision: boolean;
  readonly defaultFastModel: string;
  readonly defaultBalancedModel: string;
  readonly defaultReasoningModel: string;
  readonly envHint: string;
  isConfigured(accountId?: string | null): boolean;
  hasEnvKey?(): boolean;
  listModels(accountId?: string | null): Promise<ProviderModelInfo[]>;
  testConnection?(
    accountId?: string | null,
    overrideApiKey?: string
  ): Promise<{
    ok: boolean;
    latencyMs: number;
    detail: string;
    httpStatus?: number;
  }>;
  streamChat(params: ProviderStreamParams): Promise<ProviderStreamResult>;
}

export type ClassifiedErrorKind =
  | 'rate_limit'
  | 'server_error'
  | 'timeout'
  | 'network'
  | 'model_unavailable'
  | 'auth'
  | 'aborted'
  | 'bad_request'
  | 'unknown';

export interface ClassifiedProviderError {
  kind: ClassifiedErrorKind;
  retryable: boolean;
  failoverable: boolean;
  cooldownMs: number;
  message: string;
  httpStatus?: number;
}

export function extractCleanErrorMessage(raw: string): string {
  let msg = String(raw || 'Provider request failed').trim();
  for (let depth = 0; depth < 3; depth++) {
    const start = msg.indexOf('{');
    if (start === -1) break;
    const candidate = msg.slice(start);
    try {
      const parsed = JSON.parse(candidate);
      const inner = parsed?.error?.message || parsed?.message;
      if (typeof inner === 'string' && inner.trim()) {
        msg = inner.trim();
        continue;
      }
      break;
    } catch {
      // Handle partially truncated JSON error payloads gracefully
      const match = candidate.match(/"message"\s*:\s*"([^"]+)"/);
      if (match?.[1]) {
        msg = match[1].replace(/\\n/g, ' ').replace(/\\"/g, '"').trim();
      }
      break;
    }
  }
  return msg;
}

export function classifyProviderError(err: any): ClassifiedProviderError {
  if (!err) {
    return {
      kind: 'unknown',
      retryable: false,
      failoverable: true,
      cooldownMs: 25_000,
      message: 'Unknown provider error',
    };
  }

  const name = String(err?.name || '');
  const rawString = String(err?.message || err || 'Provider request failed');
  const rawMessage = extractCleanErrorMessage(rawString);
  const status =
    Number(err?.status ?? err?.statusCode ?? err?.code ?? 0) ||
    (/(?:\b503\b|"code"\s*:\s*503)/.test(rawString) ? 503 : undefined) ||
    (/(?:\b429\b|"code"\s*:\s*429)/.test(rawString) ? 429 : undefined);

  if (name === 'AbortError' || /aborted|abort/i.test(rawMessage)) {
    return {
      kind: 'aborted',
      retryable: false,
      failoverable: false,
      cooldownMs: 0,
      message: 'Request cancelled by user.',
      httpStatus: status,
    };
  }

  if (
    status === 429 ||
    status === 402 ||
    /429|free_limit|rate[_ ]?limit|quota|RESOURCE_EXHAUSTED|too many requests/i.test(rawMessage)
  ) {
    return {
      kind: 'rate_limit',
      retryable: false,
      failoverable: true,
      cooldownMs: 60_000,
      message: rawMessage,
      httpStatus: status || 429,
    };
  }

  if (
    /timeout|timed out|ETIMEDOUT|UND_ERR_HEADERS_TIMEOUT|DEADLINE_EXCEEDED/i.test(rawMessage)
  ) {
    return {
      kind: 'timeout',
      retryable: true,
      failoverable: true,
      cooldownMs: 20_000,
      message: rawMessage,
      httpStatus: status || 504,
    };
  }

  if (
    /ECONNREFUSED|ECONNRESET|ENOTFOUND|EAI_AGAIN|fetch failed|network|socket hang up/i.test(
      rawMessage
    )
  ) {
    return {
      kind: 'network',
      retryable: true,
      failoverable: true,
      cooldownMs: 30_000,
      message: rawMessage,
      httpStatus: status,
    };
  }

  if (
    status === 404 ||
    /model[_ ]not[_ ]found|does not exist|decommissioned|NOT_FOUND|unavailable model|not supported/i.test(
      rawMessage
    )
  ) {
    return {
      kind: 'model_unavailable',
      retryable: false,
      failoverable: true,
      cooldownMs: 15_000,
      message: rawMessage,
      httpStatus: status || 404,
    };
  }

  if (
    status === 401 ||
    status === 403 ||
    /subscription|billing|payment required|upgrade plan|API_KEY_INVALID|PERMISSION_DENIED|unauthorized|invalid api key|authentication/i.test(
      rawMessage
    )
  ) {
    return {
      kind: 'auth',
      retryable: false,
      failoverable: true,
      cooldownMs: 180_000,
      message: rawMessage,
      httpStatus: status || 401,
    };
  }

  if (
    (status && status >= 500) ||
    /500|502|503|504|overloaded|high demand|internal error|unavailable/i.test(rawMessage)
  ) {
    return {
      kind: 'server_error',
      retryable: true,
      failoverable: true,
      cooldownMs: 25_000,
      message: rawMessage,
      httpStatus: status || 503,
    };
  }

  if (status === 400) {
    return {
      kind: 'bad_request',
      retryable: false,
      failoverable: true,
      cooldownMs: 10_000,
      message: rawMessage,
      httpStatus: 400,
    };
  }

  return {
    kind: 'unknown',
    retryable: false,
    failoverable: true,
    cooldownMs: 20_000,
    message: rawMessage,
    httpStatus: status,
  };
}
