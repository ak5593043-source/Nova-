import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyElevenLabsError,
  synthesizeElevenLabsSpeech,
  resetElevenLabsCooldown,
  ELEVENLABS_PRIMARY_MODEL,
  ELEVENLABS_FAST_MODEL,
} from './elevenLabsTts.ts';
import { ELEVENLABS_JESSICA_VOICE_ID } from './ttsHelper.ts';

function makeFakeMp3Buffer(size = 640): ArrayBuffer {
  const buf = new Uint8Array(size);
  // ID3v2 / MP3 header bytes
  buf[0] = 0x49;
  buf[1] = 0x44;
  buf[2] = 0x33;
  return buf.buffer;
}

test('ElevenLabs TTS sends official endpoint, xi-api-key header, and eleven_multilingual_v2 for English, Hindi & Hinglish', async () => {
  resetElevenLabsCooldown();
  const capturedCalls: Array<{ url: string; headers: Record<string, string>; body: any }> = [];

  const mockFetch: typeof fetch = (async (input: any, init?: any) => {
    capturedCalls.push({
      url: String(input),
      headers: init?.headers || {},
      body: JSON.parse(String(init?.body || '{}')),
    });
    return new Response(makeFakeMp3Buffer(700), {
      status: 200,
      headers: { 'Content-Type': 'audio/mpeg' },
    });
  }) as typeof fetch;

  // 1. English
  const enRes = await synthesizeElevenLabsSpeech({
    text: 'Hello Sir! Welcome back to NOVA AI.',
    voiceId: ELEVENLABS_JESSICA_VOICE_ID,
    apiKey: 'test-key-never-logged',
    fetchImpl: mockFetch,
    bypassCooldown: true,
  });
  assert.equal(enRes.ok, true);
  assert.equal(enRes.modelUsed, ELEVENLABS_PRIMARY_MODEL);
  assert.ok((enRes.audioBuffer?.length || 0) >= 700);

  // 2. Hindi
  const hiRes = await synthesizeElevenLabsSpeech({
    text: 'नमस्ते सर! आज मैं आपकी क्या मदद कर सकती हूँ?',
    voiceId: ELEVENLABS_JESSICA_VOICE_ID,
    apiKey: 'test-key-never-logged',
    fetchImpl: mockFetch,
    bypassCooldown: true,
  });
  assert.equal(hiRes.ok, true);

  // 3. Hinglish in fast streaming mode
  const hinglishRes = await synthesizeElevenLabsSpeech({
    text: 'Ji Sir! Aaj aapne paani piya kya? Sab theek chal raha hai na?',
    voiceId: ELEVENLABS_JESSICA_VOICE_ID,
    fastMode: true,
    apiKey: 'test-key-never-logged',
    fetchImpl: mockFetch,
    bypassCooldown: true,
  });
  assert.equal(hinglishRes.ok, true);
  assert.equal(hinglishRes.modelUsed, ELEVENLABS_FAST_MODEL);

  assert.equal(capturedCalls.length, 3);
  assert.ok(
    capturedCalls[0].url.startsWith(
      `https://api.elevenlabs.io/v1/text-to-speech/${ELEVENLABS_JESSICA_VOICE_ID}`
    )
  );
  assert.equal(capturedCalls[0].headers['xi-api-key'], 'test-key-never-logged');
  assert.equal(capturedCalls[0].body.model_id, 'eleven_multilingual_v2');
  assert.equal(capturedCalls[2].body.model_id, 'eleven_flash_v2_5');
});

test('ElevenLabs TTS chunks long AI responses across multiple requests and concatenates audio cleanly', async () => {
  resetElevenLabsCooldown();
  let callCount = 0;

  const mockFetch: typeof fetch = (async () => {
    callCount += 1;
    return new Response(makeFakeMp3Buffer(512), {
      status: 200,
      headers: { 'Content-Type': 'audio/mpeg' },
    });
  }) as typeof fetch;

  const longText =
    'Sir, yeh ek detailed explanation hai jo multiple paragraphs mein cover hoti hai. '.repeat(32);

  const res = await synthesizeElevenLabsSpeech({
    text: longText,
    voiceId: ELEVENLABS_JESSICA_VOICE_ID,
    apiKey: 'test-key',
    fetchImpl: mockFetch,
    bypassCooldown: true,
  });

  assert.equal(res.ok, true);
  assert.ok(callCount >= 2, `Expected multi-chunk synthesis, got ${callCount}`);
  assert.equal(res.chunksSynthesized, callCount);
  assert.equal(res.audioBuffer?.length, callCount * 512);
});

test('ElevenLabs TTS cleanly handles missing key, invalid key, invalid Voice ID, quota exceeded, rate limit, and network errors', async () => {
  resetElevenLabsCooldown();

  // Missing API key
  const missing = await synthesizeElevenLabsSpeech({
    text: 'Hello Sir',
    voiceId: ELEVENLABS_JESSICA_VOICE_ID,
    apiKey: '',
    bypassCooldown: true,
  });
  assert.equal(missing.ok, false);
  assert.equal(missing.reason, 'missing_api_key');

  // Error classifier checks
  assert.equal(classifyElevenLabsError(401, '{"detail":{"status":"invalid_api_key"}}'), 'invalid_api_key');
  assert.equal(classifyElevenLabsError(401, '{"detail":{"status":"quota_exceeded"}}'), 'quota_exceeded');
  assert.equal(classifyElevenLabsError(402, 'insufficient_credits'), 'quota_exceeded');
  assert.equal(classifyElevenLabsError(404, '{"detail":{"status":"voice_not_found"}}'), 'invalid_voice_id');
  assert.equal(classifyElevenLabsError(429, 'too_many_requests'), 'rate_limited');

  // Invalid API key HTTP 401 fails fast on first attempt
  let attempts401 = 0;
  const res401 = await synthesizeElevenLabsSpeech({
    text: 'Hello Sir',
    voiceId: ELEVENLABS_JESSICA_VOICE_ID,
    apiKey: 'bad-key',
    bypassCooldown: true,
    fetchImpl: (async () => {
      attempts401 += 1;
      return new Response('{"detail":{"status":"invalid_api_key"}}', { status: 401 });
    }) as typeof fetch,
  });
  assert.equal(res401.ok, false);
  assert.equal(res401.reason, 'invalid_api_key');
  assert.equal(attempts401, 1);

  // Invalid voice ID (path traversal rejected before fetch)
  let fetchCalled = false;
  const badVoice = await synthesizeElevenLabsSpeech({
    text: 'Hello Sir',
    voiceId: '../bad/id',
    apiKey: 'valid-key',
    bypassCooldown: true,
    fetchImpl: (async () => {
      fetchCalled = true;
      return new Response('', { status: 200 });
    }) as typeof fetch,
  });
  assert.equal(badVoice.ok, false);
  assert.equal(badVoice.reason, 'invalid_voice_id');
  assert.equal(fetchCalled, false);

  // Network error fails cleanly
  const netErr = await synthesizeElevenLabsSpeech({
    text: 'Hello Sir',
    voiceId: ELEVENLABS_JESSICA_VOICE_ID,
    apiKey: 'valid-key',
    bypassCooldown: true,
    fetchImpl: (async () => {
      throw new Error('ECONNRESET');
    }) as typeof fetch,
  });
  assert.equal(netErr.ok, false);
  assert.equal(netErr.reason, 'network_error');
});
