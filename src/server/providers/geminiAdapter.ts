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
  readonly role = 'primary' as const;
  readonly engineRoleLabel = 'Priority #1 · Primary Intelligence & Multimodal';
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

    const probeModels = ['gemini-3.1-flash-lite', 'gemini-4-hydrogen'];
    let lastErr: any = null;

    for (const probeModel of probeModels) {
      try {
        const res = await Promise.race([
          gemini.models.generateContent({
            model: probeModel,
            contents: 'Reply with OK only.',
            config: { maxOutputTokens: 8 },
          }),
          new Promise<never>((_, reject) =>
            setTimeout(
              () =>
                reject(
                  Object.assign(new Error('Google Gemini connection timed out (6s).'), {
                    status: 504,
                  })
                ),
              6_000
            )
          ),
        ]);
        const latencyMs = Date.now() - startedAt;
        const okText = String(res?.text || '').trim();
        if (okText.length > 0) {
          return {
            ok: true,
            latencyMs,
            detail: `Working (${probeModel} + Vision ready)`,
            httpStatus: 200,
          };
        }
      } catch (err: any) {
        lastErr = err;
        const status = Number(err?.status ?? err?.statusCode ?? 0);
        const msg = String(err?.message || '');
        if (status === 404 || status === 503 || /high demand|overloaded|unavailable/i.test(msg)) {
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
          ? 'Invalid or restricted Google AI Studio API key.'
          : /high demand|overloaded|503/i.test(clean)
          ? 'Temporarily busy (high demand on Gemini servers).'
          : clean.slice(0, 140),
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
    const requestedModel =
      params.model && ALLOWED_GEMINI_MODELS.has(params.model)
        ? params.model
        : params.reasoningMode === 'thinking' || params.reasoningMode === 'pro'
        ? 'gemini-4-hydrogen'
        : 'gemini-3.1-flash-lite';

    // Try requested Gemini model first, then automatically try the sibling Gemini model on 503/429/404 before failing over
    const candidateModels =
      requestedModel === 'gemini-4-hydrogen'
        ? ['gemini-4-hydrogen', 'gemini-3.1-flash-lite']
        : ['gemini-3.1-flash-lite', 'gemini-4-hydrogen'];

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

    // Gemini 4 Hydrogen supports LOW, MEDIUM, HIGH, XHIGH; omit thinkingConfig on flash-lite for crisp low latency
    const level =
      params.reasoningMode === 'pro'
        ? ThinkingLevel.HIGH
        : params.reasoningMode === 'thinking'
        ? ThinkingLevel.MEDIUM
        : ThinkingLevel.LOW;

    const connectTimeoutMs = 7_500;
    let lastErr: any = null;

    for (let idx = 0; idx < candidateModels.length; idx++) {
      const activeModel = candidateModels[idx];
      const config: Record<string, any> =
        activeModel === 'gemini-4-hydrogen'
          ? {
              systemInstruction: params.systemPrompt,
              thinkingConfig: { thinkingLevel: level },
            }
          : {
              systemInstruction: params.systemPrompt,
            };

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
        lastErr = err;
        if (outputChars > 0 || params.signal?.aborted) {
          throw err;
        }
        const classified = classifyProviderError(err);
        // On auth errors, no point trying a sibling Gemini model with the same key
        if (classified.kind === 'auth') {
          throw err;
        }
        // Otherwise try the sibling Gemini model before failing over to Groq/Mistral
      }
    }

    throw lastErr || new Error('Google Gemini is temporarily unavailable.');
  }
}
