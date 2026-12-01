import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { classifyQuestion } from './questionClassifier.ts';
import { compareExpertResponses, type ExpertAnswer } from './debateEngine.ts';
import { sanitizeCouncilOutput, fusePartialCouncilResponse } from './answerFusion.ts';
import { runNovaCouncil, type CouncilStageLabel } from './councilOrchestrator.ts';
import { AIProviderManager } from '../providers/providerManager.ts';
import type {
  ProviderAdapter,
  ProviderId,
  ProviderStreamParams,
  ProviderStreamResult,
} from '../providers/types.ts';

function createMockAdapter(opts: {
  id: ProviderId;
  label: string;
  configured?: boolean;
  responseText?: string;
  failError?: Error;
  delayMs?: number;
  callCounter?: { count: number };
  customStream?: (params: ProviderStreamParams) => Promise<ProviderStreamResult>;
}): ProviderAdapter {
  const configured = opts.configured ?? true;
  return {
    id: opts.id,
    name: opts.label,
    role: opts.id === 'groq' ? 'primary' : 'backup',
    envHint: `${opts.id.toUpperCase()}_API_KEY`,
    defaultFastModel: `${opts.id}-fast`,
    defaultBalancedModel: `${opts.id}-balanced`,
    defaultReasoningModel: `${opts.id}-reasoning`,
    supportsVision: opts.id === 'openrouter' || opts.id === 'gemini',
    isConfigured: () => configured,
    listModels: async () => [
      { id: `${opts.id}-fast`, name: `${opts.label} Fast`, provider: opts.id, providerLabel: opts.label, speed: 'fast' as const },
      { id: `${opts.id}-balanced`, name: `${opts.label} Balanced`, provider: opts.id, providerLabel: opts.label, speed: 'balanced' as const },
      { id: `${opts.id}-reasoning`, name: `${opts.label} Reasoning`, provider: opts.id, providerLabel: opts.label, speed: 'reasoning' as const },
    ],
    async streamChat(params: ProviderStreamParams): Promise<ProviderStreamResult> {
      if (opts.customStream) {
        return opts.customStream(params);
      }

      if (opts.callCounter) opts.callCounter.count += 1;

      if (params.signal?.aborted) {
        const abortErr = new Error('Aborted');
        abortErr.name = 'AbortError';
        throw abortErr;
      }

      if (opts.delayMs) {
        await new Promise((resolve, reject) => {
          const timer = setTimeout(resolve, opts.delayMs);
          params.signal?.addEventListener(
            'abort',
            () => {
              clearTimeout(timer);
              const abortErr = new Error('Aborted');
              abortErr.name = 'AbortError';
              reject(abortErr);
            },
            { once: true }
          );
        });
      }

      if (opts.failError) {
        throw opts.failError;
      }

      const text = opts.responseText || `Answer from ${opts.label}`;
      params.onDelta(text);
      return {
        model: params.model || `${opts.id}-reasoning`,
        provider: opts.id,
        providerLabel: opts.label,
        outputChars: text.length,
        latencyMs: opts.delayMs || 15,
      };
    },
  };
}

describe('NOVA AI Council — Question Intelligence Classifier', () => {
  it('classifies simple greetings as SIMPLE without Council', () => {
    const res = classifyQuestion({
      messages: [{ role: 'user', content: 'Hello!' }],
      hasImages: false,
      reasoningMode: 'balanced',
    });
    assert.equal(res.category, 'SIMPLE');
    assert.equal(res.requiresCouncil, false);
  });

  it('classifies everyday informational questions as NORMAL without Council', () => {
    const res = classifyQuestion({
      messages: [{ role: 'user', content: 'What is the capital of Japan and what currency do they use?' }],
      hasImages: false,
      reasoningMode: 'balanced',
    });
    assert.equal(res.category, 'NORMAL');
    assert.equal(res.requiresCouncil, false);
  });

  it('classifies difficult physics problems as PHYSICS and activates Council', () => {
    const res = classifyQuestion({
      messages: [
        {
          role: 'user',
          content:
            'Derive the relativistic time dilation formula from Einstein postulates and prove why proper time is minimal for a twin moving at v = 0.8c.',
        },
      ],
      hasImages: false,
      reasoningMode: 'balanced',
    });
    assert.equal(res.category, 'PHYSICS');
    assert.equal(res.requiresCouncil, true);
  });

  it('classifies complex coding architecture tasks as CODING and activates Council', () => {
    const res = classifyQuestion({
      messages: [
        {
          role: 'user',
          content:
            'Design and implement a thread-safe TypeScript distributed rate limiter with sliding window logs, Redis Lua atomicity, and compare time complexity tradeoffs.',
        },
      ],
      hasImages: false,
      reasoningMode: 'balanced',
    });
    assert.equal(res.category, 'CODING');
    assert.equal(res.requiresCouncil, true);
  });

  it('classifies mathematics & chemistry problems accurately and preserves STEM directives', () => {
    const math = classifyQuestion({
      messages: [
        {
          role: 'user',
          content: 'Prove the convergence of the Fourier series and evaluate the improper integral of sin(x)/x from 0 to infinity step by step.',
        },
      ],
      hasImages: false,
      reasoningMode: 'balanced',
    });
    assert.equal(math.category, 'MATHEMATICS');
    assert.equal(math.requiresCouncil, true);

    const chem = classifyQuestion({
      messages: [
        {
          role: 'user',
          content:
            'Explain the complete SN1 vs SN2 reaction mechanism with stereochemistry, Gibbs free energy activation barrier, and calculate equilibrium constant K at 298 K.',
        },
      ],
      hasImages: false,
      reasoningMode: 'balanced',
    });
    assert.equal(chem.category, 'CHEMISTRY');
    assert.equal(chem.requiresCouncil, true);
  });

  it('classifies image queries as IMAGE_ANALYSIS and preserves vision pipeline without Council', () => {
    const res = classifyQuestion({
      messages: [{ role: 'user', content: 'Analyze this physics circuit diagram' }],
      hasImages: true,
      reasoningMode: 'balanced',
    });
    assert.equal(res.category, 'IMAGE_ANALYSIS');
    assert.equal(res.requiresCouncil, false);
  });
});

describe('NOVA AI Council — Debate Engine & Answer Fusion', () => {
  it('detects numerical divergence and polarity disagreement between independent experts', () => {
    const experts: ExpertAnswer[] = [
      {
        expertId: 'Expert A (Groq)',
        provider: 'groq',
        providerLabel: 'Groq',
        model: 'groq-reasoning',
        content:
          'Yes, this design is valid.\n\n**Calculation**\nThe dilated time is 16.67 s using Lorentz factor $\\gamma = 1.667$.',
        latencyMs: 320,
      },
      {
        expertId: 'Expert B (Mistral AI)',
        provider: 'mistral',
        providerLabel: 'Mistral AI',
        model: 'mistral-small-latest',
        content:
          'No, this assumption is incorrect under non-inertial acceleration.\n\n**Calculation**\nThe time is 25.0 s.',
        latencyMs: 410,
      },
    ];

    const debate = compareExpertResponses(
      'Is special relativity sufficient here and what is the dilated time?',
      experts,
      'PHYSICS'
    );

    assert.equal(debate.scores.length, 2);
    assert.equal(debate.hasMaterialDisagreement, true);
    assert.ok(debate.disagreements.length >= 1);
  });

  it('sanitizes judge meta-chatter and think tags cleanly', () => {
    const raw =
      '<think>internal chain of thought</think>As the NOVA AI Judge: The final velocity is $v = 12\\,\\text{m/s}$.';
    assert.equal(sanitizeCouncilOutput(raw), 'The final velocity is $v = 12\\,\\text{m/s}$.');
  });

  it('builds honest partial council note when judge fails', () => {
    const experts: ExpertAnswer[] = [
      {
        expertId: 'Expert A (Groq)',
        provider: 'groq',
        providerLabel: 'Groq',
        model: 'groq-reasoning',
        content: 'Step 1: $F = ma$.',
        latencyMs: 250,
      },
    ];
    const debate = compareExpertResponses('Derive F = ma', experts, 'PHYSICS');
    const partial = fusePartialCouncilResponse(experts, debate, 'judge_failed');
    assert.equal(partial.content, 'Step 1: $F = ma$.');
    assert.match(partial.partialNote, /Judge|partially/i);
  });
});

describe('NOVA AI Council — Orchestrator Scenarios & Zero-Budget Protection', () => {
  const physicsClassification = classifyQuestion({
    messages: [
      {
        role: 'user',
        content:
          'Derive the relativistic time dilation formula from Einstein postulates and compute dilated time for v = 0.8c.',
      },
    ],
    hasImages: false,
    reasoningMode: 'thinking',
  });

  it('runs max 2 concurrent experts + 1 third-provider Judge and emits exact lifecycle stages', async () => {
    const groqCalls = { count: 0 };
    const mistralCalls = { count: 0 };
    const pollinationsCalls = { count: 0 };

    const manager = new AIProviderManager([
      createMockAdapter({
        id: 'groq',
        label: 'Groq',
        responseText: 'Using light clock geometry: $\\Delta t = \\gamma \\Delta t_0$, with $\\gamma = 5/3 = 1.667$.',
        callCounter: groqCalls,
      }),
      createMockAdapter({
        id: 'mistral',
        label: 'Mistral AI',
        responseText: 'From invariance of $c$, $\\Delta t = \\frac{\\Delta t_0}{\\sqrt{1 - v^2/c^2}}$. For $v=0.8c$, $\\gamma = 1.667$.',
        callCounter: mistralCalls,
      }),
      createMockAdapter({
        id: 'pollinations',
        label: 'Pollinations AI',
        responseText: 'Unified derivation: $\\Delta t = \\gamma \\Delta t_0$ where $\\gamma = 1 / \\sqrt{1 - 0.8^2} = 5/3 \\approx 1.667$.',
        callCounter: pollinationsCalls,
      }),
    ]);

    const stages: CouncilStageLabel[] = [];
    let streamed = '';

    const result = await runNovaCouncil({
      providerManager: manager,
      classification: physicsClassification,
      userQuestion: 'Derive relativistic time dilation for v = 0.8c.',
      conversationMessages: [{ role: 'user', content: 'Derive relativistic time dilation for v = 0.8c.' }],
      baseSystemPrompt: 'You are NOVA.',
      reasoningMode: 'thinking',
      temperature: 0.25,
      onStatus: (s) => stages.push(s),
      onDelta: (chunk) => {
        streamed += chunk;
      },
    });

    assert.equal(result.fellBackToSingle, false);
    assert.equal(result.council?.activated, true);
    assert.equal(result.council?.status, 'completed');
    assert.equal(result.council?.expertsConsulted, 2);
    assert.equal(result.council?.expertsSucceeded, 2);
    assert.equal(result.council?.judgeUsed, true);
    // Strict budget cap: exactly 1 call each (2 experts + 1 third-party Judge)
    assert.equal(groqCalls.count, 1);
    assert.equal(mistralCalls.count, 1);
    assert.equal(pollinationsCalls.count, 1);
    assert.ok(streamed.includes('Unified derivation'));
    assert.ok(stages.includes('Analysing question'));
    assert.ok(stages.includes('Selecting AI experts'));
    assert.ok(stages.includes('Consulting experts'));
    assert.ok(stages.includes('Comparing answers'));
    assert.ok(stages.includes('Preparing final answer'));
    assert.equal(stages[stages.length - 1], 'Council completed');
  });

  it('skips unconfigured Mistral key gracefully and runs Council with Groq + Pollinations Free', async () => {
    const manager = new AIProviderManager([
      createMockAdapter({ id: 'groq', label: 'Groq', configured: true, responseText: 'Groq expert derivation.' }),
      createMockAdapter({ id: 'mistral', label: 'Mistral AI', configured: false }),
      createMockAdapter({ id: 'pollinations', label: 'Pollinations AI', configured: true, responseText: 'Pollinations expert & judge synthesis.' }),
    ]);

    const result = await runNovaCouncil({
      providerManager: manager,
      classification: physicsClassification,
      userQuestion: 'Derive time dilation.',
      conversationMessages: [{ role: 'user', content: 'Derive time dilation.' }],
      baseSystemPrompt: 'You are NOVA.',
      reasoningMode: 'thinking',
      temperature: 0.25,
      onStatus: () => {},
      onDelta: () => {},
    });

    assert.equal(result.fellBackToSingle, false);
    assert.equal(result.council?.status, 'completed');
    assert.equal(result.council?.expertsSucceeded, 2);
  });

  it('handles invalid Groq API key by continuing with surviving Mistral AI expert and marking partial', async () => {
    const manager = new AIProviderManager([
      createMockAdapter({
        id: 'groq',
        label: 'Groq',
        failError: Object.assign(new Error('401 Invalid API key'), { status: 401 }),
      }),
      createMockAdapter({
        id: 'mistral',
        label: 'Mistral AI',
        responseText: 'Valid Mistral AI physics derivation: $\\Delta t = \\gamma \\Delta t_0$.',
      }),
    ]);

    const stages: CouncilStageLabel[] = [];
    let streamed = '';

    const result = await runNovaCouncil({
      providerManager: manager,
      classification: physicsClassification,
      userQuestion: 'Derive time dilation.',
      conversationMessages: [{ role: 'user', content: 'Derive time dilation.' }],
      baseSystemPrompt: 'You are NOVA.',
      reasoningMode: 'thinking',
      temperature: 0.25,
      onStatus: (s) => stages.push(s),
      onDelta: (c) => {
        streamed += c;
      },
    });

    assert.equal(result.fellBackToSingle, false);
    assert.equal(result.council?.status, 'partial');
    assert.equal(result.council?.expertsSucceeded, 1);
    assert.equal(result.council?.judgeUsed, false);
    assert.ok(streamed.includes('Valid Mistral AI physics derivation'));
    assert.equal(stages[stages.length - 1], 'Council partially completed');
  });

  it('falls back honestly to single-provider mode when only one provider is configured', async () => {
    const manager = new AIProviderManager([
      createMockAdapter({ id: 'groq', label: 'Groq', configured: true }),
      createMockAdapter({ id: 'mistral', label: 'Mistral AI', configured: false }),
      createMockAdapter({ id: 'pollinations', label: 'Pollinations AI', configured: false }),
    ]);

    const result = await runNovaCouncil({
      providerManager: manager,
      classification: physicsClassification,
      userQuestion: 'Derive time dilation.',
      conversationMessages: [{ role: 'user', content: 'Derive time dilation.' }],
      baseSystemPrompt: 'You are NOVA.',
      reasoningMode: 'thinking',
      temperature: 0.25,
      onStatus: () => {},
      onDelta: () => {},
    });

    assert.equal(result.fellBackToSingle, true);
    assert.equal(result.council, undefined);
  });

  it('falls back cleanly when all configured providers fail so caller surfaces a clean error', async () => {
    const manager = new AIProviderManager([
      createMockAdapter({
        id: 'groq',
        label: 'Groq',
        failError: Object.assign(new Error('429 rate limit exceeded'), { status: 429 }),
      }),
      createMockAdapter({
        id: 'pollinations',
        label: 'Pollinations AI',
        failError: Object.assign(new Error('503 service unavailable'), { status: 503 }),
      }),
    ]);

    const result = await runNovaCouncil({
      providerManager: manager,
      classification: physicsClassification,
      userQuestion: 'Derive time dilation.',
      conversationMessages: [{ role: 'user', content: 'Derive time dilation.' }],
      baseSystemPrompt: 'You are NOVA.',
      reasoningMode: 'thinking',
      temperature: 0.25,
      onStatus: () => {},
      onDelta: () => {},
    });

    assert.equal(result.fellBackToSingle, true);
    assert.equal(result.finalContent, '');
  });

  it('delivers best available expert honestly with partial status when Judge fails', async () => {
    let groqCount = 0;
    let mistralCount = 0;
    const judgeFailManager = new AIProviderManager([
      createMockAdapter({
        id: 'groq',
        label: 'Groq',
        customStream: async (params) => {
          groqCount += 1;
          if (groqCount > 1) throw Object.assign(new Error('429 rate limit'), { status: 429 });
          const text = 'Step 1: $(c\\Delta t/2)^2 = (c\\Delta t_0/2)^2 + (v\\Delta t/2)^2$, giving $\\gamma = 1.667$.';
          params.onDelta(text);
          return { model: 'groq-reasoning', provider: 'groq', providerLabel: 'Groq', outputChars: text.length, latencyMs: 12 };
        },
      }),
      createMockAdapter({
        id: 'mistral',
        label: 'Mistral AI',
        customStream: async (params) => {
          mistralCount += 1;
          if (mistralCount > 1) throw Object.assign(new Error('503 busy'), { status: 503 });
          const text = 'Short answer: dilated time increases.';
          params.onDelta(text);
          return { model: 'mistral-small-latest', provider: 'mistral', providerLabel: 'Mistral AI', outputChars: text.length, latencyMs: 14 };
        },
      }),
      createMockAdapter({
        id: 'pollinations',
        label: 'Pollinations AI',
        failError: Object.assign(new Error('504 timeout'), { status: 504 }),
      }),
    ]);

    const stages: CouncilStageLabel[] = [];
    let streamed = '';

    const result = await runNovaCouncil({
      providerManager: judgeFailManager,
      classification: physicsClassification,
      userQuestion: 'Derive relativistic time dilation.',
      conversationMessages: [{ role: 'user', content: 'Derive relativistic time dilation.' }],
      baseSystemPrompt: 'You are NOVA.',
      reasoningMode: 'thinking',
      temperature: 0.25,
      onStatus: (s) => stages.push(s),
      onDelta: (c) => {
        streamed += c;
      },
    });

    assert.equal(result.fellBackToSingle, false);
    assert.equal(result.council?.status, 'partial');
    assert.equal(result.council?.judgeUsed, false);
    assert.ok(result.council?.partialNote);
    assert.ok(streamed.includes('Step 1'));
    assert.equal(stages[stages.length - 1], 'Council partially completed');
  });

  it('respects user cancellation via AbortSignal cleanly', async () => {
    const ac = new AbortController();
    const manager = new AIProviderManager([
      createMockAdapter({ id: 'groq', label: 'Groq', delayMs: 250 }),
      createMockAdapter({ id: 'pollinations', label: 'Pollinations AI', delayMs: 250 }),
    ]);

    setTimeout(() => ac.abort(), 30);

    await assert.rejects(
      () =>
        runNovaCouncil({
          providerManager: manager,
          classification: physicsClassification,
          userQuestion: 'Derive time dilation.',
          conversationMessages: [{ role: 'user', content: 'Derive time dilation.' }],
          baseSystemPrompt: 'You are NOVA.',
          reasoningMode: 'thinking',
          temperature: 0.25,
          signal: ac.signal,
          onStatus: () => {},
          onDelta: () => {},
        }),
      (err: any) => err?.name === 'AbortError'
    );
  });
});
