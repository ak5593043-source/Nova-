import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cleanTextForSpeech,
  sanitizeSpeechInput,
  detectSpeechLanguage,
  splitSpeechIntoChunks,
  inferSpeechEmotion,
} from './ttsHelper.ts';
import {
  resolveNovaVoicePreset,
  getNovaVoiceCatalog,
  validateElevenLabsVoiceId,
  buildElevenLabsVoiceSettings,
  DEFAULT_GIRL_ELEVENLABS_ID,
  DEFAULT_BOY_ELEVENLABS_ID,
} from './neuralTtsService.ts';
import { pickEdgeNeuralVoice, buildEdgeEmotionProsody } from './edgeTtsService.ts';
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

test('ElevenLabs voice preset resolution, validation, and studio voice_settings work safely', () => {
  const catalog = getNovaVoiceCatalog();
  assert.equal(catalog.recommendedGirlVoiceId, DEFAULT_GIRL_ELEVENLABS_ID);
  assert.equal(catalog.recommendedBoyVoiceId, DEFAULT_BOY_ELEVENLABS_ID);
  assert.equal(catalog.girl.length, 5);
  assert.equal(catalog.boy.length, 7);

  // Curated verified premade voices
  assert.equal(resolveNovaVoicePreset('el:cgSgspJ2msm6clMCkdW9', 'female').name, 'Jessica');
  assert.equal(resolveNovaVoicePreset('el:TX3LPaxmHKxFdv7VOQHJ', 'male').name, 'Liam');
  assert.equal(resolveNovaVoicePreset('el:pNInz6obpgDQGcFmaJgB', 'male').name, 'Adam');

  // Custom / Voice Library IDs (e.g., Akshita) allowed strictly when alphanumeric 10-40 chars
  const custom = resolveNovaVoicePreset('el:CustomVoiceID123456', 'female', 'Akshita');
  assert.equal(custom.voiceId, 'CustomVoiceID123456');
  assert.equal(custom.name, 'Akshita');
  assert.equal(custom.isCustom, true);

  // Blocks path traversal & invalid legacy URIs
  assert.equal(validateElevenLabsVoiceId('../../etc/passwd'), null);
  assert.equal(resolveNovaVoicePreset('../../etc/passwd', 'female').voiceId, DEFAULT_GIRL_ELEVENLABS_ID);
  assert.equal(resolveNovaVoicePreset('nova:gemini-kore', 'female').voiceId, DEFAULT_GIRL_ELEVENLABS_ID);
  assert.equal(resolveNovaVoicePreset('nova:gemini-puck', 'male').voiceId, DEFAULT_BOY_ELEVENLABS_ID);

  // Dynamic emotion-adaptive voice_settings (never flat monotone style=0.0)
  assert.equal(inferSpeechEmotion('Wah! Kya shaandaar kaam kiya 🎉'), 'excited');
  assert.equal(inferSpeechEmotion('Namaste Jagjit, kaise ho? 😊'), 'warm');
  assert.equal(inferSpeechEmotion('Sorry, bura laga, chinta mat karo 🌙'), 'empathetic');
  assert.equal(inferSpeechEmotion('Warning! OTP ya password mat share karna'), 'urgent');
  assert.equal(inferSpeechEmotion('Haha arre yaar mast mazak tha 😂'), 'playful');
  assert.equal(inferSpeechEmotion('Kya lagta hai iske baare mein?'), 'curious');

  const neutralStudio = buildElevenLabsVoiceSettings('nova-studio', 'neutral');
  assert.equal(neutralStudio.stability, 0.38);
  assert.equal(neutralStudio.style, 0.28);
  assert.equal(neutralStudio.use_speaker_boost, true);
  assert.ok((buildElevenLabsVoiceSettings('nova-studio', 'excited').style ?? 0) > 0.5);
  assert.ok((buildElevenLabsVoiceSettings('nova-expressive', 'excited').style ?? 0) > 0.65);
  assert.ok(buildElevenLabsVoiceSettings('nova-calm', 'empathetic').stability > 0.6);
  // eleven_v3 snaps stability to discrete buckets and omits unsupported style
  const v3Excited = buildElevenLabsVoiceSettings('nova-studio', 'excited', 'eleven_v3');
  assert.equal(v3Excited.stability, 0.0);
  assert.equal(v3Excited.style, undefined);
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

test('Edge Neural free voice fallback selects natural Hindi/Hinglish/English voices with emotion prosody', () => {
  assert.equal(pickEdgeNeuralVoice('female', 'hi'), 'hi-IN-SwaraNeural');
  assert.equal(pickEdgeNeuralVoice('male', 'hi'), 'hi-IN-MadhurNeural');
  assert.equal(pickEdgeNeuralVoice('female', 'hinglish'), 'en-IN-NeerjaExpressiveNeural');
  assert.equal(pickEdgeNeuralVoice('male', 'en'), 'en-US-AndrewMultilingualNeural');

  const excited = buildEdgeEmotionProsody('excited', 'nova-expressive');
  assert.equal(excited.rate, '+8%');
  assert.ok(parseInt(excited.pitch, 10) > 10);

  const calm = buildEdgeEmotionProsody('empathetic', 'nova-calm');
  assert.ok(parseInt(calm.rate, 10) < 0);
  assert.ok(parseInt(calm.pitch, 10) < 0);
});
