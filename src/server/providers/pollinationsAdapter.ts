import {
  type ProviderAdapter,
  type ProviderModelInfo,
  type ProviderStreamParams,
  type ProviderStreamResult,
  extractCleanErrorMessage,
} from './types.ts';
import { stripPrivateReasoningTags } from './thinkFilter.ts';

/**
 * Pollinations AI — 100% Free Zero-Key OpenAI-Compatible Text Engine.
 * Works immediately with NO API key required (`https://text.pollinations.ai/openai/chat/completions`),
 * or with an optional free `POLLINATIONS_API_KEY` (`https://gen.pollinations.ai/v1/chat/completions`)
 * for higher limits. Uses fast non-streaming JSON delivery and respects 402/429 cooldowns strictly.
 */
export class PollinationsProviderAdapter implements ProviderAdapter {
  readonly id = 'pollinations' as const;
  readonly name = 'Pollinations AI';
  readonly role = 'backup' as const;
  readonly engineRoleLabel = '100% Free Zero-Key Backup';
  readonly supportsVision = false;
  readonly defaultFastModel = 'openai-fast';
  readonly defaultBalancedModel = 'openai-fast';
  readonly defaultReasoningModel = 'openai-fast';
  readonly envHint = 'No API key required (optional POLLINATIONS_API_KEY)';

  private getApiKey(): string | null {
    const key = process.env.POLLINATIONS_API_KEY?.trim();
    return key && key.length > 5 ? key : null;
  }

  private getEndpoint(): string {
    return this.getApiKey()
      ? 'https://gen.pollinations.ai/v1/chat/completions'
      : 'https://text.pollinations.ai/openai/chat/completions';
  }

  isConfigured(): boolean {
    // Always ready out of the box with zero API key!
    return true;
  }

  async testConnection(): Promise<{
    ok: boolean;
    latencyMs: number;
    detail: string;
    httpStatus?: number;
  }> {
    const startedAt = Date.now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8_000);
    try {
      const res = await fetch('https://text.pollinations.ai/models', {
        method: 'GET',
        signal: controller.signal,
      });
      const latencyMs = Date.now() - startedAt;
      if (!res.ok) {
        return {
          ok: false,
          latencyMs,
          detail: `Pollinations returned HTTP ${res.status}`,
          httpStatus: res.status,
        };
      }
      const list: any = await res.json().catch(() => []);
      const count = Array.isArray(list) ? list.length : 1;
      return {
        ok: true,
        latencyMs,
        detail: this.getApiKey()
          ? `Connected with API key (${count} free models)`
          : `Connected free zero-key (${count} model${count === 1 ? '' : 's'} available)`,
        httpStatus: 200,
      };
    } catch (err: any) {
      return {
        ok: false,
        latencyMs: Date.now() - startedAt,
        detail: extractCleanErrorMessage(err?.message || 'Pollinations connection failed'),
      };
    } finally {
      clearTimeout(timer);
    }
  }

  async listModels(): Promise<ProviderModelInfo[]> {
    return [
      {
        id: 'openai-fast',
        name: 'Pollinations OpenAI Fast (100% Free)',
        provider: 'pollinations',
        providerLabel: this.name,
        speed: 'fast',
        supportsCoding: true,
        supportsReasoning: true,
        supportsVision: false,
      },
    ];
  }

  async streamChat(params: ProviderStreamParams): Promise<ProviderStreamResult> {
    if (params.signal?.aborted) {
      throw Object.assign(new Error('Request aborted'), { name: 'AbortError' });
    }

    const startedAt = Date.now();
    const apiKey = this.getApiKey();
    const endpoint = this.getEndpoint();
    const model = params.model || this.defaultFastModel;

    const timeoutController = new AbortController();
    const timeoutId = setTimeout(() => timeoutController.abort(), 28_000);
    const onExternalAbort = () => timeoutController.abort();
    if (params.signal) {
      params.signal.addEventListener('abort', onExternalAbort, { once: true });
    }

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (apiKey) {
      headers.Authorization = `Bearer ${apiKey}`;
    }

    const formattedMessages = [
      { role: 'system', content: params.systemPrompt },
      ...params.messages.map((m) => ({
        role: m.role === 'assistant' ? 'assistant' : 'user',
        content: m.content || '',
      })),
    ];

    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers,
        signal: timeoutController.signal,
        body: JSON.stringify({
          model,
          messages: formattedMessages,
          stream: false,
          temperature: params.temperature,
          max_tokens: Math.min(params.maxTokens || 2048, 4096),
        }),
      });

      if (!response.ok) {
        const errBody = await response.text().catch(() => '');
        const cleanMsg = extractCleanErrorMessage(errBody || response.statusText || `HTTP ${response.status}`);
        const err: any = new Error(`${this.name} HTTP ${response.status}: ${cleanMsg.slice(0, 220)}`);
        // Treat keyless 402 free-limit throttle identically to 429 rate_limit so failover + cooldown happen immediately
        err.status = response.status === 402 ? 429 : response.status;
        throw err;
      }

      const json: any = await response.json();
      const rawContent = String(json?.choices?.[0]?.message?.content || '');
      const cleanText = stripPrivateReasoningTags(rawContent).trim();

      if (!cleanText) {
        throw new Error('Pollinations AI returned an empty response.');
      }

      params.onDelta(cleanText);

      return {
        provider: 'pollinations',
        providerLabel: this.name,
        model,
        outputChars: cleanText.length,
        latencyMs: Date.now() - startedAt,
      };
    } catch (err: any) {
      if (params.signal?.aborted) {
        throw Object.assign(new Error('Request aborted'), { name: 'AbortError' });
      }
      if (err?.name === 'AbortError') {
        throw Object.assign(new Error('Pollinations AI timed out after 28s.'), { status: 504 });
      }
      throw err;
    } finally {
      clearTimeout(timeoutId);
      if (params.signal) {
        params.signal.removeEventListener('abort', onExternalAbort);
      }
    }
  }
}
