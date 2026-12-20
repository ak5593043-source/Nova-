import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cleanTextForSpeech,
  sanitizeSpeechInput,
  detectSpeechLanguage,
  splitSpeechIntoChunks,
} from './ttsHelper.ts';
import {
  isValidElevenLabsVoiceId,
  extractElevenLabsVoiceId,
} from './elevenLabsService.ts';
import {
  setUserProviderKey,
  getUserProviderKey,
  getUserProviderKeyMeta,
  removeUserProviderKey,
  scrubSecretsFromText,
} from './providers/providerKeyStore.ts';

test('cleanTextForSpeech strips markdown, code blocks, URLs, and action tags', () => {
  const input =
    '# Hello\nHere is **bold** text and `code` and a [link](https://example.com).\n```js\nconst x = 1;\n```\n[ACTION:{"type":"instagram_open"}]\n[PDF:{"title":"Doc","content":"Hi"}]';
  const cleaned = cleanTextForSpeech(input);
  assert.equal(cleaned.includes('ACTION'), false);
  assert.equal(cleaned.includes('[PDF'), false);
  assert.equal(cleaned.includes('```'), false);
  assert.equal(cleaned.includes('**'), false);
  assert.equal(cleaned.includes('https://example.com'), false);
  assert.equal(cleaned.includes('bold'), true);
});

test('cleanTextForSpeech converts LaTeX formulas into natural spoken phrases', () => {
  const cleaned = cleanTextForSpeech('The answer is $x^2 + \\frac{1}{2}$ and $\\sqrt{9} = 3$.');
  assert.ok(cleaned.includes('squared'));
  assert.ok(cleaned.includes('1 divided by 2'));
  assert.ok(cleaned.includes('square root of 9'));
  assert.equal(cleaned.includes('\\frac'), false);
});

test('sanitizeSpeechInput removes control characters and emojis while preserving Hindi', () => {
  const result = sanitizeSpeechInput('नमस्ते दोस्त 😊\u0007 कैसे हो?');
  assert.equal(result.includes('😊'), false);
  assert.equal(result.includes('नमस्ते दोस्त'), true);
});

test('detectSpeechLanguage identifies Hindi, Hinglish, and English accurately', () => {
  assert.equal(detectSpeechLanguage('नमस्ते, मैं आपकी कैसे मदद कर सकती हूँ?'), 'hi');
  assert.equal(detectSpeechLanguage('Haan bhai, bilkul theek hoon! Batao kya kaam hai?'), 'hinglish');
  assert.equal(detectSpeechLanguage('Good morning, how is the weather today?'), 'en');
});

test('splitSpeechIntoChunks preserves long replies completely without truncation', () => {
  const parts = Array.from(
    { length: 40 },
    (_, i) => `Section ${i + 1}: This is a detailed long explanation sentence for ElevenLabs voice output.`
  );
  parts.push('Final ending sentence guaranteed spoken.');
  const longText = parts.join(' ');
  const chunks = splitSpeechIntoChunks(longText, 420);
  assert.ok(chunks.length >= 8);
  for (const c of chunks) {
    assert.ok(c.length <= 420, `Chunk exceeded 420 chars: ${c.length}`);
  }
  const combined = chunks.join(' ');
  assert.ok(combined.includes('Section 1:'));
  assert.ok(combined.includes('Final ending sentence guaranteed spoken.'));
});

test('ElevenLabs voice ID validation rejects path traversal and accepts valid IDs', () => {
  assert.equal(isValidElevenLabsVoiceId('EXAVITQu4vr4xnSDxMaL'), true);
  assert.equal(isValidElevenLabsVoiceId('../../etc/passwd'), false);
  assert.equal(isValidElevenLabsVoiceId('short'), false);
  assert.equal(extractElevenLabsVoiceId('elevenlabs:EXAVITQu4vr4xnSDxMaL'), 'EXAVITQu4vr4xnSDxMaL');
  assert.equal(extractElevenLabsVoiceId('elevenlabs:../../bad'), null);
});

test('Encrypted key vault stores, masks, scrubs, and removes ElevenLabs keys per account', () => {
  const fakeKey = 'sk_test_fake_elevenlabs_key_1234567890';
  const saved = setUserProviderKey('elevenlabs', fakeKey, 'user:test_el');
  assert.equal(saved.maskedKey, '••••7890');
  assert.equal(getUserProviderKey('elevenlabs', 'user:test_el'), fakeKey);
  assert.equal(getUserProviderKey('elevenlabs', 'user:other'), null);
  assert.equal(getUserProviderKeyMeta('elevenlabs', 'user:test_el').hasUserKey, true);
  assert.equal(scrubSecretsFromText(`Error with ${fakeKey}`, 'user:test_el').includes(fakeKey), false);
  assert.equal(removeUserProviderKey('elevenlabs', 'user:test_el'), true);
  assert.equal(getUserProviderKey('elevenlabs', 'user:test_el'), null);
});
