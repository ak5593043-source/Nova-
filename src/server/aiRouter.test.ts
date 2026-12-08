import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { routeChatRequest, inferProviderFromModelId } from './aiRouter.ts';

describe('Smart AI Auto Router 3.0 (Gemini Primary Multimodal · Groq Ultra-Fast · Mistral Fallback · Pollinations Image)', () => {
  it('routes simple greetings to Groq ultra-fast first with Gemini → Mistral → Pollinations automatic failover', () => {
    const decision = routeChatRequest({
      messages: [{ role: 'user', content: 'Hello!' }],
      hasImages: false,
      routingMode: 'auto',
      reasoningMode: 'balanced',
    });

    assert.equal(decision.category, 'simple');
    assert.equal(decision.effectiveReasoningMode, 'fast');
    assert.equal(decision.candidates[0].provider, 'groq');
    assert.equal(decision.candidates[0].model, 'openai/gpt-oss-20b');
    assert.deepEqual(
      decision.candidates.map((c) => c.provider),
      ['groq', 'gemini', 'mistral', 'pollinations']
    );
    assert.equal(
      decision.candidates.some((c) => ['openrouter', 'nvidia'].includes(c.provider)),
      false
    );
  });

  it('routes general balanced explanations to Gemini primary first with Groq → Mistral → Pollinations backups', () => {
    const decision = routeChatRequest({
      messages: [{ role: 'user', content: 'Explain how photosynthesis works in plants with key stages' }],
      hasImages: false,
      routingMode: 'auto',
      reasoningMode: 'balanced',
    });

    assert.equal(decision.candidates[0].provider, 'gemini');
    assert.deepEqual(
      decision.candidates.map((c) => c.provider),
      ['gemini', 'groq', 'mistral', 'pollinations']
    );
  });

  it('routes explicit fast mode to Groq first for instant answers', () => {
    const decision = routeChatRequest({
      messages: [{ role: 'user', content: 'Explain how photosynthesis works in plants' }],
      hasImages: false,
      routingMode: 'auto',
      reasoningMode: 'fast',
    });

    assert.equal(decision.effectiveReasoningMode, 'fast');
    assert.equal(decision.candidates[0].provider, 'groq');
    assert.equal(decision.candidates[1].provider, 'gemini');
  });

  it('routes complex mathematics & physics reasoning to Gemini first with Groq → Mistral → Pollinations backups', () => {
    const decision = routeChatRequest({
      messages: [{ role: 'user', content: 'Solve the integral of x^2 * sin(x) dx step by step' }],
      hasImages: false,
      routingMode: 'auto',
      reasoningMode: 'balanced',
    });

    assert.equal(decision.category, 'math_science');
    assert.equal(decision.effectiveReasoningMode, 'thinking');
    assert.equal(decision.candidates[0].provider, 'gemini');
    assert.deepEqual(
      decision.candidates.map((c) => c.provider),
      ['gemini', 'groq', 'mistral', 'pollinations']
    );
    assert.ok(decision.recommendedTemperature <= 0.35);
  });

  it('routes hard multi-step coding to Gemini first and quick coding to Groq first with full failover', () => {
    const hardDecision = routeChatRequest({
      messages: [
        {
          role: 'user',
          content: 'Write a TypeScript async LRU cache with O(1) get/put and fix race conditions in React useEffect',
        },
      ],
      hasImages: false,
      routingMode: 'auto',
      reasoningMode: 'balanced',
    });

    assert.equal(hardDecision.category, 'coding');
    assert.equal(hardDecision.candidates[0].provider, 'gemini');
    assert.equal(hardDecision.candidates[1].provider, 'groq');
    assert.equal(hardDecision.candidates[2].provider, 'mistral');
    assert.ok(hardDecision.recommendedTemperature <= 0.25);

    const fastCodeDecision = routeChatRequest({
      messages: [{ role: 'user', content: 'Write a quick JS function to reverse a string' }],
      hasImages: false,
      routingMode: 'auto',
      reasoningMode: 'balanced',
    });
    assert.equal(fastCodeDecision.category, 'coding');
    assert.equal(fastCodeDecision.candidates[0].provider, 'groq');
    assert.equal(fastCodeDecision.candidates[1].provider, 'gemini');
  });

  it('routes vision requests to Google Gemini Vision first → Groq Vision → Mistral Pixtral Vision', () => {
    const decision = routeChatRequest({
      messages: [{ role: 'user', content: 'Explain this diagram' }],
      hasImages: true,
      routingMode: 'auto',
      reasoningMode: 'balanced',
    });

    assert.equal(decision.category, 'vision');
    assert.deepEqual(
      decision.candidates.map((c) => c.provider),
      ['gemini', 'groq', 'mistral']
    );
    assert.equal(decision.candidates[0].model, 'gemini-4-hydrogen');
    assert.equal(decision.candidates[1].model, 'qwen/qwen3.8-27b');
    assert.equal(decision.candidates[2].model, 'pixtral-12b-2409');
  });

  it('routes deep research & long-context requests to Gemini first with Groq fallback', () => {
    const deepDecision = routeChatRequest({
      messages: [{ role: 'user', content: 'Compare solar vs nuclear energy policies in India' }],
      hasImages: false,
      routingMode: 'auto',
      reasoningMode: 'balanced',
      isDeepResearch: true,
    });
    assert.equal(deepDecision.candidates[0].provider, 'gemini');
    assert.equal(deepDecision.candidates[1].provider, 'groq');

    const longCtxDecision = routeChatRequest({
      messages: [{ role: 'user', content: 'Summarize the attached notes' }],
      hasImages: false,
      routingMode: 'auto',
      reasoningMode: 'balanced',
      totalContextChars: 18_000,
    });
    assert.equal(longCtxDecision.candidates[0].provider, 'gemini');
    assert.equal(longCtxDecision.candidates[1].provider, 'groq');
  });

  it('routes image generation prompts or forced image mode to Pollinations primary image engine', () => {
    const decision = routeChatRequest({
      messages: [{ role: 'user', content: 'A futuristic neon Tokyo street in rain 16:9' }],
      hasImages: false,
      routingMode: 'auto',
      reasoningMode: 'balanced',
      forceImageGen: true,
    });

    assert.equal(decision.category, 'image_gen');
    assert.equal(decision.imageGenAnalysis.isImageGen, true);
    assert.equal(decision.imageGenAnalysis.aspectRatio, '16:9');
    assert.equal(decision.candidates[0].provider, 'pollinations');
  });

  it('honors preferredProvider=gemini while keeping automatic failover chain intact', () => {
    const decision = routeChatRequest({
      messages: [{ role: 'user', content: 'Explain WebSockets vs Server-Sent Events' }],
      hasImages: false,
      routingMode: 'auto',
      reasoningMode: 'balanced',
      preferredProvider: 'gemini',
    });

    assert.equal(decision.candidates[0].provider, 'gemini');
    assert.equal(decision.candidates[1].provider, 'groq');
    assert.equal(decision.candidates[2].provider, 'mistral');
  });

  it('honors manual Gemini or Mistral model selection while appending automatic failover backups', () => {
    const gemDecision = routeChatRequest({
      messages: [{ role: 'user', content: 'Compare REST and GraphQL architectures' }],
      hasImages: false,
      routingMode: 'manual',
      reasoningMode: 'balanced',
      selectedModel: 'gemini-4-hydrogen',
    });

    assert.equal(gemDecision.candidates[0].provider, 'gemini');
    assert.equal(gemDecision.candidates[0].model, 'gemini-4-hydrogen');
    assert.equal(gemDecision.candidates.slice(1).some((c) => c.provider === 'groq'), true);

    const mistralDecision = routeChatRequest({
      messages: [{ role: 'user', content: 'Summarize quantum entanglement' }],
      hasImages: false,
      routingMode: 'manual',
      reasoningMode: 'balanced',
      selectedModel: 'mistral-small-latest',
    });

    assert.equal(mistralDecision.candidates[0].provider, 'mistral');
    assert.equal(mistralDecision.candidates[0].model, 'mistral-small-latest');
    assert.equal(mistralDecision.candidates.slice(1).some((c) => c.provider === 'groq'), true);
  });

  it('infers providers accurately from Groq, Gemini, Mistral, and Pollinations model IDs only', () => {
    assert.equal(inferProviderFromModelId('openai/gpt-oss-120b'), 'groq');
    assert.equal(inferProviderFromModelId('qwen/qwen3.8-27b'), 'groq');
    assert.equal(inferProviderFromModelId('gemini-4-hydrogen'), 'gemini');
    assert.equal(inferProviderFromModelId('gemini-3.1-flash-lite'), 'gemini');
    assert.equal(inferProviderFromModelId('openai-fast'), 'pollinations');
    assert.equal(inferProviderFromModelId('mistral-small-latest'), 'mistral');
    assert.equal(inferProviderFromModelId('pixtral-12b-2409'), 'mistral');
    assert.equal(inferProviderFromModelId('openrouter/free'), null);
    assert.equal(inferProviderFromModelId('meta/llama-3.3-70b-instruct'), null);
  });

  it('routes conversational Voice Mode prompts to ultra-fast non-reasoning voice models for instant replies', () => {
    const voiceDecision = routeChatRequest({
      messages: [
        {
          role: 'user',
          content: 'Aaj ka din kaisa chal raha hai aur mujhe thoda motivation do please',
        },
      ],
      hasImages: false,
      routingMode: 'auto',
      reasoningMode: 'balanced',
      isVoiceMode: true,
    });

    assert.equal(voiceDecision.category, 'simple');
    assert.equal(voiceDecision.effectiveReasoningMode, 'fast');
    assert.equal(voiceDecision.candidates[0].provider, 'groq');
    assert.equal(voiceDecision.candidates[0].model, 'openai/gpt-oss-20b');
    assert.equal(voiceDecision.candidates[1].provider, 'gemini');
    assert.equal(voiceDecision.candidates[1].model, 'gemini-3.1-flash-lite');
    assert.equal(voiceDecision.candidates[2].provider, 'mistral');
    assert.equal(voiceDecision.candidates[3].provider, 'pollinations');
  });
});
