import { ThinkingLevel } from '@google/genai';
import {
  getGeminiClient,
  createEphemeralGeminiClient,
  hasEnvGeminiKey,
} from '../groq.ts';
import {
  type ProviderAdapter,
  type ProviderModelInfo,
  type ProviderStreamParams,
  type ProviderStreamResult,
  classifyProviderError,
  extractCleanErrorMessage,
} from './types.ts';
import { PROVIDER_DOCS_URLS, scrubSecretsFromText } from './providerKeyStore.ts';
import { ThinkTagStreamFilter } from './thinkFilter.ts';

const GEMINI_CURATED_MODELS: ProviderModelInfo[] = [
  {
    id: 'gemini-4-hydrogen',
    name: 'Gemini 4 Hydrogen (Fast Multimodal + Vision)',
    provider: 'gemini',
    providerLabel: 'Google Gemini',
    speed: 'balanced',
    supportsVision: true,
    supportsReasoning: true,
    supportsCoding: true,
    contextWindow: 1_000_000,
  },
  {
    id: 'gemini-3.1-flash-lite',
    name: 'Gemini 3.1 Flash Lite (Ultra-Fast Free Tier)',
    provider: 'gemini',
    providerLabel: 'Google Gemini',
    speed: 'fast',
    supportsVision: true,
    supportsReasoning: false,
    supportsCoding: true,
    contextWindow: 1_000_000,
  },
];

const ALLOWED_GEMINI_MODELS = new Set(['gemini-4-hydrogen', 'gemini-3.1-flash-lite']);

export class GeminiProviderAdapter implements ProviderAdapter {
  readonly id = 'gemini' as const;
  readonly name = 'Google Gemini';
  readonly role = 'backup' as const;
  readonly engineRoleLabel = 'Priority #2 · Multimodal Vision & Reasoning';
  readonly optional = false;
  readonly docsUrl = PROVIDER_DOCS_URLS.gemini;
  readonly supportsVision = true;
  readonly defaultFastModel = 'gemini-4-hydrogen';
  readonly defaultBalancedModel = 'gemini-4-hydrogen';
  readonly defaultReasoningModel = 'gemini-4-hydrogen';
  readonly envHint = 'GEMINI_API_KEY (Free at aistudio.google.com/apikey)';

  isConfigured(accountId?: string | null): boolean {
    return Boolean(getGeminiClient(accountId ?? undefined));
  }

  hasEnvKey(): boolean {
    return hasEnvGeminiKey();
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
    const gemini = trimmedOverride
      ? createEphemeralGeminiClient(trimmedOverride)
      : getGeminiClient(accountId ?? undefined);
    if (!gemini) {
      return {
        ok: false,
        latencyMs: 0,
        detail: 'GEMINI_API_KEY is not configured. Get a free key at aistudio.google.com/apikey.',
        httpStatus: 401,
      };
    }

    const probeModels = ['gemini-4-hydrogen', 'gemini-3.1-flash-lite'];
    let lastErr: any = null;

    for (const probeModel of probeModels) {
      try {
        const modelInfo = await Promise.race([
          gemini.models.get({ model: probeModel }),
          new Promise<never>((_, reject) =>
            setTimeout(
              () =>
                reject(
                  Object.assign(new Error('Google Gemini connection timed out (10s).'), {
                    status: 504,
                  })
                ),
              10_000
            )
          ),
        ]);
        const latencyMs = Date.now() - startedAt;
        const displayName = modelInfo?.displayName || probeModel;
        return {
          ok: true,
          latencyMs,
          detail: `Connected (${displayName} + Vision ready)`,
          httpStatus: 200,
        };
      } catch (err: any) {
        lastErr = err;
        const status = Number(err?.status ?? err?.statusCode ?? 0);
        if (status === 404) {
          continue;
        }
        break;
      }
    }

    const status = Number(lastErr?.status ?? lastErr?.statusCode ?? 0) || undefined;
    const clean = scrubSecretsFromText(
      extractCleanErrorMessage(lastErr?.message || 'Google Gemini connection test failed'),
      accountId
    );
    return {
      ok: false,
      latencyMs: Date.now() - startedAt,
      detail:
        status === 400 || status === 401 || status === 403 || /API_KEY_INVALID|PERMISSION_DENIED/i.test(clean)
          ? 'Invalid or restricted Google AI Studio API key. Verify your key at aistudio.google.com/apikey.'
          : clean,
      httpStatus: status,
    };
  }

  async listModels(accountId?: string | null): Promise<ProviderModelInfo[]> {
    if (!this.isConfigured(accountId)) return [];
    return GEMINI_CURATED_MODELS;
  }

  async streamChat(params: ProviderStreamParams): Promise<ProviderStreamResult> {
    const gemini = getGeminiClient(params.accountId ?? undefined);
    if (!gemini) {
      throw Object.assign(new Error('GEMINI_API_KEY is not configured on the server.'), {
        status: 401,
      });
    }

    if (params.signal?.aborted) {
      throw Object.assign(new Error('Request aborted'), { name: 'AbortError' });
    }

    const startedAt = Date.now();
    const activeModel =
      params.model && ALLOWED_GEMINI_MODELS.has(params.model)
        ? params.model
        : 'gemini-4-hydrogen';

    const conversationText = params.messages
      .slice(-14)
      .map((m) => `${m.role.toUpperCase()}: ${m.content}`)
      .join('\n\n');

    const hasImages = Boolean(params.images && params.images.length > 0);
    const contents: any = hasImages
      ? {
          parts: [
            ...params.images!.slice(0, 4).map((img) => ({
              inlineData: {
                mimeType: img.mimeType || 'image/jpeg',
                data: img.base64,
              },
            })),
            {
              text: `Please thoroughly analyze, read, OCR, solve math/formulas if shown, and answer clearly regarding the attached image(s).\n\nConversation Context:\n${conversationText}`,
            },
          ],
        }
      : conversationText;

    // Gemini 4 Hydrogen supports LOW, MEDIUM, HIGH, XHIGH (never MINIMAL or deprecated sampling params)
    // Use LOW for fast/balanced/emotional to keep time-to-first-token crisp, MEDIUM for thinking, HIGH for pro
    const level =
      params.reasoningMode === 'pro'
        ? ThinkingLevel.HIGH
        : params.reasoningMode === 'thinking'
        ? ThinkingLevel.MEDIUM
        : ThinkingLevel.LOW;

    const config: Record<string, any> = {
      systemInstruction: params.systemPrompt,
      thinkingConfig: { thinkingLevel: level },
    };

    const connectTimeoutMs = 12_000;
    let outputChars = 0;

    try {
      const streamPromise = gemini.models.generateContentStream({
        model: activeModel,
        contents,
        config,
      });

      const timeoutPromise = new Promise<never>((_, reject) => {
        const timer = setTimeout(() => {
          reject(
            Object.assign(
              new Error(`Gemini (${activeModel}) timed out waiting for response (${connectTimeoutMs}ms).`),
              { status: 504 }
            )
          );
        }, connectTimeoutMs);
        streamPromise.finally(() => clearTimeout(timer)).catch(() => {});
      });

      const stream = await Promise.race([streamPromise, timeoutPromise]);
      const thinkFilter = new ThinkTagStreamFilter();

      for await (const chunk of stream) {
        if (params.signal?.aborted) {
          throw Object.assign(new Error('Request aborted'), { name: 'AbortError' });
        }
        const delta = chunk.text || '';
        if (delta) {
          const clean = thinkFilter.push(delta);
          if (clean) {
            outputChars += clean.length;
            params.onDelta(clean);
          }
        }
      }

      const trailing = thinkFilter.flush();
      if (trailing) {
        outputChars += trailing.length;
        params.onDelta(trailing);
      }

      if (outputChars === 0) {
        throw new Error(`Gemini (${activeModel}) returned an empty stream.`);
      }

      return {
        provider: 'gemini',
        providerLabel: this.name,
        model: activeModel,
        outputChars,
        latencyMs: Date.now() - startedAt,
      };
    } catch (err: any) {
      // Let AIProviderManager cleanly fail over to Groq 120B / OpenAI Engine when Hydrogen is busy
      classifyProviderError(err);
      throw err;
    }
  }
}
