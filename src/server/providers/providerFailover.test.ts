import test from 'node:test';
import assert from 'node:assert/strict';
import { AIProviderManager } from './providerManager.ts';
import type { ProviderAdapter, ProviderId, ProviderStreamParams, ProviderStreamResult } from './types.ts';

function createMockAdapter(
  id: ProviderId,
  name: string,
  behavior: (params: ProviderStreamParams) => Promise<ProviderStreamResult>
): ProviderAdapter {
  return {
    id,
    name,
    role: id === 'gemini' ? 'primary' : 'backup',
    supportsVision: true,
    defaultFastModel: `${id}-fast`,
    defaultBalancedModel: `${id}-balanced`,
    defaultReasoningModel: `${id}-pro`,
    envHint: `${id.toUpperCase()}_API_KEY`,
    isConfigured: () => true,
    hasEnvKey: () => true,
    listModels: async () => [],
    streamChat: behavior,
  };
}

test('AIProviderManager automatically fails over from Gemini (429 rate limit) to Groq without losing the reply', async () => {
  const geminiAdapter = createMockAdapter('gemini', 'Google Gemini', async () => {
    const err: any = new Error('429 RESOURCE_EXHAUSTED quota exceeded for key AIzaSyFAKEKEY12345678901234567890');
    err.status = 429;
    throw err;
  });

  const groqAdapter = createMockAdapter('groq', 'Groq', async (params) => {
    const reply = 'Hello from Groq failover!';
    params.onDelta('Hello ');
    params.onDelta('from Groq failover!');
    return {
      provider: 'groq',
      providerLabel: 'Groq',
      model: params.model,
      text: reply,
      outputChars: reply.length,
      latencyMs: 42,
    };
  });

  const manager = new AIProviderManager([geminiAdapter, groqAdapter], async () => {});

  const chunks: string[] = [];
  let selectedEvent: any = null;

  const outcome = await manager.executeStream({
    candidates: [
      { provider: 'gemini', model: 'gemini-2.5-flash' },
      { provider: 'groq', model: 'llama-3.3-70b-versatile' },
    ],
    systemPrompt: 'You are Xenosh.',
    messages: [{ role: 'user', content: 'Namaste!' }],
    reasoningMode: 'balanced',
    temperature: 0.7,
    onProviderSelected: (info) => {
      selectedEvent = info;
    },
    onDelta: (c) => chunks.push(c),
  });

  assert.equal(outcome.provider, 'groq');
  assert.equal(outcome.switchedFrom, 'gemini');
  assert.equal(outcome.switchReason, 'rate limited');
  assert.equal(chunks.join(''), 'Hello from Groq failover!');
  assert.equal(selectedEvent?.switchedFrom, 'gemini');

  // Gemini should now be in cooldown and its recorded error must scrub any API key pattern
  assert.equal(manager.isProviderHealthy('gemini'), false);
  const snapshots = manager.getHealthSnapshots();
  const geminiSnap = snapshots.find((s) => s.id === 'gemini')!;
  const groqSnap = snapshots.find((s) => s.id === 'groq')!;
  assert.ok(!geminiSnap.lastError?.includes('AIzaSyFAKEKEY'));
  assert.equal(groqSnap.failoverWins, 1);
  assert.equal(groqSnap.status, 'active');
});

test('AIProviderManager automatically fails over when Groq is down (503) to Gemini, and to Mistral if both are down', async () => {
  const groqDown = createMockAdapter('groq', 'Groq', async () => {
    const err: any = new Error('503 Service Unavailable with secret gsk_FAKEGROQKEY12345678901234567890');
    err.status = 503;
    throw err;
  });

  const geminiDown = createMockAdapter('gemini', 'Google Gemini', async () => {
    const err: any = new Error('503 Backend overloaded');
    err.status = 503;
    throw err;
  });

  const mistralUp = createMockAdapter('mistral', 'Mistral AI', async (params) => {
    const reply = 'Recovered via Mistral!';
    params.onDelta(reply);
    return {
      provider: 'mistral',
      providerLabel: 'Mistral AI',
      model: params.model,
      text: reply,
      outputChars: reply.length,
      latencyMs: 65,
    };
  });

  const manager = new AIProviderManager([groqDown, geminiDown, mistralUp], async () => {});

  const chunks: string[] = [];
  const outcome = await manager.executeStream({
    candidates: [
      { provider: 'groq', model: 'llama-3.3-70b-versatile' },
      { provider: 'gemini', model: 'gemini-2.5-flash' },
      { provider: 'mistral', model: 'mistral-small-latest' },
    ],
    systemPrompt: 'You are Xenosh.',
    messages: [{ role: 'user', content: 'Test failover' }],
    reasoningMode: 'fast',
    temperature: 0.5,
    onDelta: (c) => chunks.push(c),
  });

  assert.equal(outcome.provider, 'mistral');
  assert.equal(outcome.switchedFrom, 'groq');
  assert.equal(chunks.join(''), 'Recovered via Mistral!');

  // Ensure Groq secret was scrubbed from health snapshot
  const groqSnap = manager.getHealthSnapshots().find((s) => s.id === 'groq')!;
  assert.ok(!groqSnap.lastError?.includes('gsk_FAKEGROQKEY'));
});

test('AIProviderManager scrubs secrets even when all providers fail', async () => {
  const groqErr = createMockAdapter('groq', 'Groq', async () => {
    const err: any = new Error('Auth failed for key gsk_SECRETLEAKTEST12345678901234567890');
    err.status = 401;
    throw err;
  });

  const manager = new AIProviderManager([groqErr], async () => {});

  await assert.rejects(
    async () => {
      await manager.executeStream({
        candidates: [{ provider: 'groq', model: 'llama-3.3-70b-versatile' }],
        systemPrompt: 'You are Xenosh.',
        messages: [{ role: 'user', content: 'Hello' }],
        reasoningMode: 'balanced',
        temperature: 0.7,
        onDelta: () => {},
      });
    },
    (err: any) => {
      assert.ok(err instanceof Error);
      assert.ok(!err.message.includes('gsk_SECRETLEAKTEST'));
      return true;
    }
  );
});
