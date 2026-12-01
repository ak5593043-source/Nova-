import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { AIProviderManager } from './providerManager.ts';
import { ThinkTagStreamFilter, stripPrivateReasoningTags } from './thinkFilter.ts';
import {
  parseGroqRetryCooldownMs,
  markGroqModelRateLimited,
  isGroqModelInCooldown,
  clearGroqModelCooldowns,
} from './groqAdapter.ts';
import type { ProviderAdapter, ProviderId, ProviderModelInfo, ProviderStreamParams, ProviderStreamResult } from './types.ts';

function makeFakeAdapter(
  id: ProviderId,
  opts: {
    name?: string;
    configured?: boolean;
    supportsVision?: boolean;
    streamImpl: (params: ProviderStreamParams) => Promise<ProviderStreamResult>;
  }
): ProviderAdapter {
  return {
    id,
    name: opts.name ?? id,
    role: id === 'gemini' ? 'primary' : 'backup',
    supportsVision: opts.supportsVision ?? false,
    defaultFastModel: `${id}-fast`,
    defaultBalancedModel: `${id}-balanced`,
    defaultReasoningModel: `${id}-reasoning`,
    envHint: `${id.toUpperCase()}_API_KEY`,
    isConfigured: () => opts.configured ?? true,
    listModels: async (): Promise<ProviderModelInfo[]> => [
      {
        id: `${id}-balanced`,
        name: `${id} Balanced`,
        provider: id,
        providerLabel: opts.name ?? id,
        speed: 'balanced',
        supportsVision: opts.supportsVision ?? false,
        supportsReasoning: true,
        supportsCoding: true,
      },
    ],
    streamChat: opts.streamImpl,
  };
}

describe('AIProviderManager failover, health & no-duplicate guarantees', () => {
  it('automatically switches from failing primary to healthy backup on 429 rate limit', async () => {
    const calls: string[] = [];
    const primary = makeFakeAdapter('gemini', {
      name: 'Google Gemini',
      streamImpl: async () => {
        calls.push('gemini');
        const err: any = new Error('Resource exhausted (429)');
        err.status = 429;
        throw err;
      },
    });
    const backup = makeFakeAdapter('groq', {
      name: 'Groq',
      streamImpl: async (params) => {
        calls.push('groq');
        params.onDelta('Hello ');
        params.onDelta('from backup!');
        return {
          provider: 'groq',
          providerLabel: 'Groq',
          model: params.model,
          outputChars: 18,
          latencyMs: 42,
        };
      },
    });

    const mgr = new AIProviderManager([primary, backup], async () => {});
    const chunks: string[] = [];
    let selectedInfo: any = null;

    const outcome = await mgr.executeStream({
      candidates: [
        { provider: 'gemini', model: 'gemini-4-hydrogen' },
        { provider: 'groq', model: 'llama-3.3-70b-versatile' },
      ],
      systemPrompt: 'Test',
      messages: [{ role: 'user', content: 'Hi' }],
      reasoningMode: 'balanced',
      temperature: 0.5,
      onProviderSelected: (info) => {
        selectedInfo = info;
      },
      onDelta: (c) => chunks.push(c),
    });

    assert.deepEqual(calls, ['gemini', 'groq']);
    assert.equal(chunks.join(''), 'Hello from backup!');
    assert.equal(outcome.provider, 'groq');
    assert.equal(outcome.switchedFrom, 'gemini');
    assert.equal(selectedInfo?.provider, 'groq');
    assert.equal(selectedInfo?.switchedFrom, 'gemini');
    assert.equal(selectedInfo?.reason, 'rate limited');

    // Primary should now be marked unhealthy (rate_limited cooldown)
    assert.equal(mgr.isProviderHealthy('gemini'), false);
    const snap = mgr.getHealthSnapshots().find((s) => s.id === 'gemini');
    assert.equal(snap?.status, 'rate_limited');
    assert.equal(snap?.consecutiveFailures, 1);

    // Subsequent call immediately prefers healthy Groq first without hammering cooled-down Gemini
    calls.length = 0;
    await mgr.executeStream({
      candidates: [
        { provider: 'gemini', model: 'gemini-4-hydrogen' },
        { provider: 'groq', model: 'llama-3.3-70b-versatile' },
      ],
      systemPrompt: 'Test',
      messages: [{ role: 'user', content: 'Second question' }],
      reasoningMode: 'balanced',
      temperature: 0.5,
      onDelta: () => {},
    });
    assert.deepEqual(calls, ['groq']);

    // Auto-recovery once cooldown expires
    const futureNow = (snap?.cooldownUntil ?? Date.now()) + 1000;
    assert.equal(mgr.isProviderHealthy('gemini', futureNow), true);
  });

  it('STRICT NO-DUPLICATE GUARD: never replays on backup if primary disconnects AFTER emitting tokens', async () => {
    const calls: string[] = [];
    const primary = makeFakeAdapter('gemini', {
      name: 'Google Gemini',
      streamImpl: async (params) => {
        calls.push('gemini');
        params.onDelta('Partial answer ');
        throw new Error('ECONNRESET mid-stream socket closed');
      },
    });
    const backup = makeFakeAdapter('groq', {
      name: 'Groq',
      streamImpl: async (params) => {
        calls.push('groq');
        params.onDelta('DUPLICATE ANSWER');
        return {
          provider: 'groq',
          providerLabel: 'Groq',
          model: params.model,
          outputChars: 16,
          latencyMs: 10,
        };
      },
    });

    const mgr = new AIProviderManager([primary, backup], async () => {});
    const emitted: string[] = [];

    await assert.rejects(
      async () => {
        await mgr.executeStream({
          candidates: [
            { provider: 'gemini', model: 'gemini-4-hydrogen' },
            { provider: 'groq', model: 'llama-3.3-70b-versatile' },
          ],
          systemPrompt: 'Test',
          messages: [{ role: 'user', content: 'Explain gravity' }],
          reasoningMode: 'balanced',
          temperature: 0.5,
          onDelta: (c) => emitted.push(c),
        });
      },
      (err: any) => Boolean(err?.partialPreserved)
    );

    assert.deepEqual(calls, ['gemini']);
    assert.equal(emitted.join(''), 'Partial answer ');
  });

  it('skips non-vision providers when request contains images', async () => {
    const calls: string[] = [];
    const groqNoVision = makeFakeAdapter('groq', {
      name: 'Groq',
      supportsVision: false,
      streamImpl: async () => {
        calls.push('groq');
        return {
          provider: 'groq',
          providerLabel: 'Groq',
          model: 'm',
          outputChars: 5,
          latencyMs: 10,
        };
      },
    });
    const openrouterVision = makeFakeAdapter('openrouter', {
      name: 'OpenRouter',
      supportsVision: true,
      streamImpl: async (params) => {
        calls.push('openrouter');
        params.onDelta('I see a cat');
        return {
          provider: 'openrouter',
          providerLabel: 'OpenRouter',
          model: params.model,
          outputChars: 11,
          latencyMs: 55,
        };
      },
    });

    const mgr = new AIProviderManager([groqNoVision, openrouterVision], async () => {});
    const outcome = await mgr.executeStream({
      candidates: [
        { provider: 'groq', model: 'llama-3.3-70b-versatile' },
        { provider: 'openrouter', model: 'google/gemini-2.5-flash' },
      ],
      systemPrompt: 'Test',
      messages: [{ role: 'user', content: 'What is in this photo?' }],
      images: [{ mimeType: 'image/png', base64: 'AAAA' }],
      reasoningMode: 'balanced',
      temperature: 0.4,
      onDelta: () => {},
    });

    assert.deepEqual(calls, ['openrouter']);
    assert.equal(outcome.provider, 'openrouter');
  });
});

describe('ThinkTagStreamFilter (Thinking Mode private CoT sanitizer)', () => {
  it('strips <think>...</think> even when tags are fragmented across SSE chunks', () => {
    const filter = new ThinkTagStreamFilter();
    const chunks = ['<thi', 'nk>Secret internal chain of thought', ' step 2</th', 'ink>\n\nThe final answer is 42.'];
    let out = '';
    for (const c of chunks) {
      out += filter.push(c);
    }
    out += filter.flush();
    assert.equal(out, 'The final answer is 42.');
  });

  it('strips <reasoning> and <thought> blocks while preserving visible math with < operators', () => {
    const raw = 'If x < 5 then <reasoning>hidden scratchpad</reasoning> x + 1 < 6.';
    assert.equal(stripPrivateReasoningTags(raw), 'If x < 5 then  x + 1 < 6.');
  });
});

describe('Provider error unwrapping & 503 classification', () => {
  it('unwraps nested Google Gemini 503 high-demand JSON payloads cleanly', async () => {
    const { classifyProviderError, extractCleanErrorMessage } = await import('./types.ts');
    const nested =
      '{"error":{"message":"{\\n  \\"error\\": {\\n    \\"code\\": 503,\\n    \\"message\\": \\"This model is currently experiencing high demand. Spikes in demand are usually temporary. Please try again later.\\"\\n  }\\n}"}}';
    const clean = extractCleanErrorMessage(nested);
    assert.equal(
      clean,
      'This model is currently experiencing high demand. Spikes in demand are usually temporary. Please try again later.'
    );
    const classified = classifyProviderError(new Error(nested));
    assert.equal(classified.kind, 'server_error');
    assert.equal(classified.retryable, true);
    assert.equal(classified.failoverable, true);
    assert.equal(classified.httpStatus, 503);
  });
});

describe('Strict untested-until-tested provider connection verification', () => {
  it('never marks a configured provider as Active until testProvider() succeeds', async () => {
    const groqAdapter: ProviderAdapter = {
      ...makeFakeAdapter('groq', {
        name: 'Groq',
        configured: true,
        streamImpl: async () => ({
          provider: 'groq',
          providerLabel: 'Groq',
          model: 'openai/gpt-oss-20b',
          outputChars: 5,
          latencyMs: 25,
        }),
      }),
      role: 'primary',
      engineRoleLabel: 'Primary Text',
      testConnection: async () => ({
        ok: true,
        latencyMs: 84,
        detail: 'Connected · 6 models reachable',
      }),
    };

    const geminiAdapter: ProviderAdapter = {
      ...makeFakeAdapter('gemini', {
        name: 'Google Gemini',
        configured: true,
        streamImpl: async () => {
          throw new Error('unused');
        },
      }),
      role: 'primary_vision',
      engineRoleLabel: 'Primary Vision',
      testConnection: async () => ({
        ok: false,
        latencyMs: 112,
        detail: 'Invalid API key (401)',
        httpStatus: 401,
      }),
    };

    const openrouterAdapter: ProviderAdapter = {
      ...makeFakeAdapter('openrouter', {
        name: 'OpenRouter',
        configured: false,
        streamImpl: async () => {
          throw new Error('unused');
        },
      }),
      role: 'multi-model',
      engineRoleLabel: 'Multi-Model Fallback',
    };

    const mgr = new AIProviderManager([groqAdapter, geminiAdapter, openrouterAdapter], async () => {});

    // Before testing: configured providers MUST be 'configured_untested', NEVER 'active'
    const initial = mgr.getHealthSnapshots();
    const initialGroq = initial.find((s) => s.id === 'groq');
    const initialGemini = initial.find((s) => s.id === 'gemini');
    const initialOpenRouter = initial.find((s) => s.id === 'openrouter');

    assert.equal(initialGroq?.status, 'configured_untested');
    assert.equal(initialGroq?.verified, false);
    assert.equal(initialGemini?.status, 'configured_untested');
    assert.equal(initialGemini?.verified, false);
    assert.equal(initialOpenRouter?.status, 'not_configured');
    assert.equal(initialOpenRouter?.verified, false);

    // Testing Groq succeeds -> transitions to 'active' and verified: true
    const groqTest = await mgr.testProvider('groq');
    assert.equal(groqTest.ok, true);
    assert.equal(groqTest.status, 'active');
    assert.equal(groqTest.latencyMs, 84);

    // Testing Gemini fails (401) -> transitions to 'failed' and verified: false
    const geminiTest = await mgr.testProvider('gemini');
    assert.equal(geminiTest.ok, false);
    assert.equal(geminiTest.status, 'failed');

    // Testing unconfigured OpenRouter -> stays 'not_configured'
    const openrouterTest = await mgr.testProvider('openrouter');
    assert.equal(openrouterTest.ok, false);
    assert.equal(openrouterTest.status, 'not_configured');

    const after = mgr.getHealthSnapshots();
    assert.equal(after.find((s) => s.id === 'groq')?.status, 'active');
    assert.equal(after.find((s) => s.id === 'groq')?.verified, true);
    assert.equal(after.find((s) => s.id === 'gemini')?.status, 'failed');
    assert.equal(after.find((s) => s.id === 'gemini')?.verified, false);
    assert.equal(after.find((s) => s.id === 'openrouter')?.status, 'not_configured');
  });

  it('supports pre-save dry-run testing with overrideApiKey without marking unconfigured provider active permanently', async () => {
    let seenOverrideKey: string | undefined;
    const openrouterAdapter: ProviderAdapter = {
      ...makeFakeAdapter('openrouter', {
        name: 'OpenRouter',
        configured: false,
        streamImpl: async () => {
          throw new Error('unused');
        },
      }),
      role: 'multi-model',
      engineRoleLabel: 'Multi-Model Router',
      testConnection: async (_accountId, overrideApiKey) => {
        seenOverrideKey = overrideApiKey;
        if (overrideApiKey === 'sk-or-v1-valid-draft-key') {
          return { ok: true, latencyMs: 65, detail: 'Connected · Free tier verified' };
        }
        return { ok: false, latencyMs: 50, detail: 'Invalid API key (401)', httpStatus: 401 };
      },
    };

    const mgr = new AIProviderManager([openrouterAdapter], async () => {});

    // Dry-run with bogus key fails cleanly
    const bad = await mgr.testProvider('openrouter', undefined, 'sk-or-v1-wrong-key');
    assert.equal(bad.ok, false);
    assert.equal(bad.status, 'failed');
    assert.equal(seenOverrideKey, 'sk-or-v1-wrong-key');

    // Dry-run with valid draft key succeeds
    const good = await mgr.testProvider('openrouter', undefined, 'sk-or-v1-valid-draft-key');
    assert.equal(good.ok, true);
    assert.equal(good.status, 'active');

    // Because no key was saved yet, snapshot still truthfully reports not_configured
    const snap = mgr.getHealthSnapshots().find((s) => s.id === 'openrouter');
    assert.equal(snap?.status, 'not_configured');
    assert.equal(snap?.verified, false);
  });

  it('skips unconfigured optional NVIDIA completely without blocking Groq -> OpenRouter -> Gemini routing', async () => {
    const calls: string[] = [];
    const groqFail = makeFakeAdapter('groq', {
      name: 'Groq',
      configured: true,
      streamImpl: async () => {
        calls.push('groq');
        throw Object.assign(new Error('429 rate limited'), { status: 429 });
      },
    });
    const openrouterOk = makeFakeAdapter('openrouter', {
      name: 'OpenRouter',
      configured: true,
      streamImpl: async (params) => {
        calls.push('openrouter');
        params.onDelta('Answered via OpenRouter');
        return {
          provider: 'openrouter',
          providerLabel: 'OpenRouter',
          model: params.model,
          outputChars: 23,
          latencyMs: 38,
        };
      },
    });
    const nvidiaOptionalUnconfigured: ProviderAdapter = {
      ...makeFakeAdapter('nvidia', {
        name: 'NVIDIA NIM (Optional)',
        configured: false,
        streamImpl: async () => {
          calls.push('nvidia');
          throw new Error('Should never be called when unconfigured');
        },
      }),
      optional: true,
    };

    const mgr = new AIProviderManager([groqFail, openrouterOk, nvidiaOptionalUnconfigured], async () => {});
    const chunks: string[] = [];
    const res = await mgr.executeStream({
      candidates: [
        { provider: 'groq', model: 'openai/gpt-oss-20b' },
        { provider: 'openrouter', model: 'openrouter/free' },
        { provider: 'nvidia', model: 'meta/llama-3.3-70b-instruct' },
      ],
      systemPrompt: 'Test',
      messages: [{ role: 'user', content: 'Hi' }],
      reasoningMode: 'balanced',
      temperature: 0.5,
      onDelta: (c) => chunks.push(c),
    });

    assert.deepEqual(calls, ['groq', 'openrouter']);
    assert.equal(res.provider, 'openrouter');
    assert.equal(chunks.join(''), 'Answered via OpenRouter');
    assert.equal(mgr.getHealthSnapshots().find((s) => s.id === 'nvidia')?.optional, true);
  });
});

describe('Groq per-model 429 TPD/TPM cooldown', () => {
  it('cools down TPD-exhausted models and automatically expires cooldown after duration', () => {
    clearGroqModelCooldowns();
    const tpdErr = {
      status: 429,
      message:
        '429 {"error":{"message":"Rate limit reached for model `openai/gpt-oss-120b` on tokens per day (TPD): Limit 200000, Used 199359, Requested 2519. Please try again in 12m30s."}}',
    };

    const parsedMs = parseGroqRetryCooldownMs(tpdErr);
    assert.equal(parsedMs, (12 * 60 + 30) * 1000);

    const start = 1_700_000_000_000;
    markGroqModelRateLimited('openai/gpt-oss-120b', tpdErr, start);

    assert.equal(isGroqModelInCooldown('openai/gpt-oss-120b', start + 5_000), true);
    assert.equal(isGroqModelInCooldown('llama-3.3-70b-versatile', start + 5_000), false);
    assert.equal(isGroqModelInCooldown('openai/gpt-oss-120b', start + parsedMs + 1), false);
    clearGroqModelCooldowns();
  });
});


