import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cleanTextForSpeech,
  escapeForEdgeTts,
  detectSpeechLanguage,
  selectEdgeVoiceForLanguage,
  resolveVoiceTonePreset,
  resolveElevenLabsVoice,
  splitSpeechIntoChunks,
  NOVA_VOICE_PRESET,
  ELEVENLABS_SAMAR_VOICE_ID,
  ELEVENLABS_SAMAR_VOICE_URI,
  ELEVENLABS_GUDDU_VOICE_ID,
  ELEVENLABS_GUDDU_VOICE_URI,
  ELEVENLABS_TARA_VOICE_ID,
  ELEVENLABS_TARA_VOICE_URI,
  ELEVENLABS_JESSICA_VOICE_ID,
  ELEVENLABS_JESSICA_VOICE_URI,
} from './ttsHelper';

test('cleanTextForSpeech strips markdown, code blocks, ACTION tags, and PDF tags cleanly', () => {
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

test('escapeForEdgeTts neutralizes XML/SSML reserved characters', () => {
  const result = escapeForEdgeTts(`Tom & Jerry <hello> "world" 'test' 😊`);
  assert.equal(result.includes('&'), false);
  assert.equal(result.includes('<'), false);
  assert.equal(result.includes('>'), false);
  assert.equal(result.includes('"'), false);
  assert.equal(result.includes("'"), false);
  assert.equal(result.includes('😊'), false);
});

test('splitSpeechIntoChunks splits long responses into compact <= 280 char sentence chunks', () => {
  const longText = 'नमस्ते जगजीत, यह एक टेस्ट वाक्य है। '.repeat(25);
  const chunks = splitSpeechIntoChunks(longText, 280, 2400);
  assert.ok(chunks.length >= 3);
  for (const c of chunks) {
    assert.ok(c.length <= 280, `Chunk exceeded 280 chars: ${c.length}`);
  }
});

test('detectSpeechLanguage accurately identifies Hindi, Hinglish, and English', () => {
  assert.equal(detectSpeechLanguage('नमस्ते जगजीत, मैं नोवा हूँ।'), 'hi');
  assert.equal(detectSpeechLanguage('Tum kaise ho aur kya kar rahe ho?'), 'hinglish');
  assert.equal(detectSpeechLanguage('Good morning, how is the weather today?'), 'en');
});

test('NOVA_VOICE_PRESET uses sweet female neural voices (Gemini 3.8 + AvaMultilingual/Swara) across all presets', () => {
  assert.equal(NOVA_VOICE_PRESET.voiceName, 'hi-IN-SwaraNeural');
  assert.equal(NOVA_VOICE_PRESET.englishVoiceName, 'en-US-AvaMultilingualNeural');
  assert.equal(NOVA_VOICE_PRESET.geminiVoiceName, 'Kore');
  assert.equal(NOVA_VOICE_PRESET.pitch, '+3Hz');
  assert.equal(NOVA_VOICE_PRESET.warmEq, true);
  assert.equal(selectEdgeVoiceForLanguage('hi'), 'hi-IN-SwaraNeural');
  assert.equal(selectEdgeVoiceForLanguage('en'), 'en-US-AvaMultilingualNeural');
  assert.equal(resolveVoiceTonePreset('nova-expressive').voiceName, 'hi-IN-SwaraNeural');
  assert.equal(resolveVoiceTonePreset('nova-expressive').englishVoiceName, 'en-US-JennyNeural');
  assert.equal(resolveVoiceTonePreset('nova-expressive').geminiVoiceName, 'Zephyr');
  assert.equal(resolveVoiceTonePreset('nova-calm').englishVoiceName, 'en-IN-NeerjaNeural');
  assert.equal(resolveVoiceTonePreset('nova-calm').rate, '-4%');
});

test('cleanTextForSpeech converts LaTeX formulas into natural spoken phrases', () => {
  const cleaned = cleanTextForSpeech('The answer is $x^2 + \\frac{1}{2}$ and $\\sqrt{9} = 3$.');
  assert.ok(cleaned.includes('squared'));
  assert.ok(cleaned.includes('1 divided by 2'));
  assert.ok(cleaned.includes('square root of 9'));
  assert.equal(cleaned.includes('\\frac'), false);
});

test('resolveElevenLabsVoice resolves Tara for Girl voice, Samar for Boy voice, and blocks cross-gender or untrusted IDs', () => {
  // Female Xenosh defaults to Tara
  const femaleTara = resolveElevenLabsVoice('jarvis-female', ELEVENLABS_TARA_VOICE_URI);
  assert.equal(femaleTara?.voiceId, ELEVENLABS_TARA_VOICE_ID);
  assert.equal(femaleTara?.voiceLabel, 'Xenosh · Tara (ElevenLabs)');

  const femaleDefault = resolveElevenLabsVoice('jarvis-female', '');
  assert.equal(femaleDefault?.voiceId, ELEVENLABS_TARA_VOICE_ID);

  // Jessica remains allowlisted for Female Xenosh
  const femaleJessica = resolveElevenLabsVoice('jarvis-female', ELEVENLABS_JESSICA_VOICE_URI);
  assert.equal(femaleJessica?.voiceId, ELEVENLABS_JESSICA_VOICE_ID);

  // Boy Xenosh defaults to Samar (KWuQEGxZQtpWhRutt6g6)
  const maleSamar = resolveElevenLabsVoice('jarvis-male', ELEVENLABS_SAMAR_VOICE_URI);
  assert.equal(maleSamar?.voiceId, ELEVENLABS_SAMAR_VOICE_ID);
  assert.equal(maleSamar?.voiceLabel, 'Xenosh · Samar (ElevenLabs)');

  const maleDefault = resolveElevenLabsVoice('jarvis-male', '');
  assert.equal(maleDefault?.voiceId, ELEVENLABS_SAMAR_VOICE_ID);

  // Guddu remains allowlisted as alternate male voice
  const maleGuddu = resolveElevenLabsVoice('jarvis-male', ELEVENLABS_GUDDU_VOICE_URI);
  assert.equal(maleGuddu?.voiceId, ELEVENLABS_GUDDU_VOICE_ID);

  // Strict cross-gender blocking
  assert.equal(resolveElevenLabsVoice('jarvis-male', ELEVENLABS_TARA_VOICE_URI), null);
  assert.equal(resolveElevenLabsVoice('jarvis-male', ELEVENLABS_JESSICA_VOICE_URI), null);
  assert.equal(resolveElevenLabsVoice('jarvis-female', ELEVENLABS_SAMAR_VOICE_URI), null);
  assert.equal(resolveElevenLabsVoice('jarvis-female', ELEVENLABS_GUDDU_VOICE_URI), null);
  assert.equal(resolveElevenLabsVoice('jarvis-female', 'hi-IN-MadhurNeural'), null);

  // Legacy Edge selections upgrade cleanly to Tara (Female) / Samar (Male)
  assert.equal(resolveElevenLabsVoice('jarvis-female', 'hi-IN-SwaraNeural')?.voiceId, ELEVENLABS_TARA_VOICE_ID);
  assert.equal(resolveElevenLabsVoice('jarvis-male', 'hi-IN-MadhurNeural')?.voiceId, ELEVENLABS_SAMAR_VOICE_ID);

  // Arbitrary/path-traversal voice IDs are strictly rejected
  assert.equal(resolveElevenLabsVoice('jarvis-female', '../../admin'), null);
  assert.equal(resolveElevenLabsVoice('jarvis-male', 'elevenlabs:unknownVoice123'), null);
});
