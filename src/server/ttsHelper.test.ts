import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cleanTextForSpeech,
  sanitizeSpeechInput,
  detectSpeechLanguage,
  splitSpeechIntoChunks,
} from './ttsHelper.ts';
import {
  resolveNovaVoicePreset,
  getNovaVoiceCatalog,
} from './neuralTtsService.ts';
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
    (_, i) => `Section ${i + 1}: This is a detailed long explanation sentence for Neural TTS voice output.`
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

test('AI Studio voice preset resolution returns Zoya and Arjun defaults safely', () => {
  const catalog = getNovaVoiceCatalog();
  assert.equal(catalog.recommendedGirlVoiceId, 'gemini-kore');
  assert.equal(catalog.recommendedBoyVoiceId, 'gemini-puck');
  assert.equal(catalog.girl.length, 8);
  assert.equal(catalog.boy.length, 4);
  assert.equal(resolveNovaVoicePreset('nova:gemini-kore', 'female').engineVoice, 'Kore');
  assert.equal(resolveNovaVoicePreset('nova:gemini-aoede', 'female').engineVoice, 'Aoede');
  assert.equal(resolveNovaVoicePreset('nova:gemini-leda', 'female').engineVoice, 'Leda');
  assert.equal(resolveNovaVoicePreset('nova:gemini-puck', 'male').engineVoice, 'Puck');
  assert.equal(resolveNovaVoicePreset('../../etc/passwd', 'female').voiceId, 'gemini-kore');
  assert.equal(resolveNovaVoicePreset('nova:swara', 'female').voiceId, 'gemini-kore');
  assert.equal(resolveNovaVoicePreset('nova:madhur', 'male').voiceId, 'gemini-puck');
});

test('Encrypted key vault stores, masks, scrubs, and removes provider keys per account', () => {
  const fakeKey = 'gsk_test_fake_groq_key_1234567890';
  const saved = setUserProviderKey('groq', fakeKey, 'user:test_vault');
  assert.equal(saved.maskedKey, '••••7890');
  assert.equal(getUserProviderKey('groq', 'user:test_vault'), fakeKey);
  assert.equal(getUserProviderKey('groq', 'user:other'), null);
  assert.equal(getUserProviderKeyMeta('groq', 'user:test_vault').hasUserKey, true);
  assert.equal(scrubSecretsFromText(`Error with ${fakeKey}`, 'user:test_vault').includes(fakeKey), false);
  assert.equal(removeUserProviderKey('groq', 'user:test_vault'), true);
  assert.equal(getUserProviderKey('groq', 'user:test_vault'), null);
});
