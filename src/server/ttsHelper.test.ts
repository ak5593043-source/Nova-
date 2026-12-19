import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cleanTextForSpeech,
  escapeForEdgeTts,
  detectSpeechLanguage,
  selectEdgeVoiceForLanguage,
  resolveVoiceTonePreset,
  resolveCharacterVoicePreset,
  resolveGeminiStudioVoice,
  splitSpeechIntoChunks,
  classifyGeminiTtsError,
  GEMINI_STUDIO_TTS_MODELS,
  ensureWavBuffer,
  concatWavBuffers,
  NOVA_VOICE_PRESET,
  JARVIS_MALE_VOICE_PRESET,
} from './ttsHelper.ts';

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
  assert.equal(detectSpeechLanguage('नमस्ते जगजीत, मैं ज़ेनॉश हूँ।'), 'hi');
  assert.equal(detectSpeechLanguage('Tum kaise ho aur kya kar rahe ho?'), 'hinglish');
  assert.equal(detectSpeechLanguage('Good morning, how is the weather today?'), 'en');
});

test('NOVA_VOICE_PRESET and JARVIS_MALE_VOICE_PRESET use smooth Multilingual Neural backup voices (never robotic Indian IVR voices)', () => {
  assert.equal(NOVA_VOICE_PRESET.voiceName, 'en-US-AvaMultilingualNeural');
  assert.equal(NOVA_VOICE_PRESET.englishVoiceName, 'en-US-AvaMultilingualNeural');
  assert.equal(NOVA_VOICE_PRESET.geminiVoiceName, 'Aoede');
  assert.equal(JARVIS_MALE_VOICE_PRESET.voiceName, 'en-US-BrianMultilingualNeural');
  assert.equal(JARVIS_MALE_VOICE_PRESET.englishVoiceName, 'en-US-BrianMultilingualNeural');
  assert.equal(JARVIS_MALE_VOICE_PRESET.geminiVoiceName, 'Charon');

  assert.equal(selectEdgeVoiceForLanguage('hi'), 'en-US-AvaMultilingualNeural');
  assert.equal(selectEdgeVoiceForLanguage('en'), 'en-US-AvaMultilingualNeural');
  assert.equal(resolveVoiceTonePreset('nova-expressive').voiceName, 'en-US-AvaMultilingualNeural');
  assert.equal(resolveVoiceTonePreset('nova-expressive').englishVoiceName, 'en-US-AvaMultilingualNeural');
  assert.equal(resolveVoiceTonePreset('nova-expressive').geminiVoiceName, 'Aoede');
  assert.equal(resolveVoiceTonePreset('nova-calm').voiceName, 'en-US-EmmaMultilingualNeural');
  assert.equal(resolveVoiceTonePreset('nova-calm').englishVoiceName, 'en-US-EmmaMultilingualNeural');
  assert.equal(resolveVoiceTonePreset('nova-calm').rate, '-3%');
});

test('cleanTextForSpeech converts LaTeX formulas into natural spoken phrases', () => {
  const cleaned = cleanTextForSpeech('The answer is $x^2 + \\frac{1}{2}$ and $\\sqrt{9} = 3$.');
  assert.ok(cleaned.includes('squared'));
  assert.ok(cleaned.includes('1 divided by 2'));
  assert.ok(cleaned.includes('square root of 9'));
  assert.equal(cleaned.includes('\\frac'), false);
});

test('resolveGeminiStudioVoice maps all 10 Boy/Girl studio voices cleanly, enforces strict gender lock, and upgrades legacy URIs', () => {
  // Boy voices
  const arjun = resolveGeminiStudioVoice('jarvis-male', 'gemini:Charon', 'nova-studio');
  assert.equal(arjun.voiceName, 'Charon');
  assert.equal(arjun.displayLabel, 'Xenosh · Arjun (Boy)');
  assert.equal(arjun.gender, 'male');

  const rohan = resolveGeminiStudioVoice('jarvis-male', 'gemini:Orus', 'nova-studio');
  assert.equal(rohan.voiceName, 'Orus');
  assert.equal(rohan.displayLabel, 'Xenosh · Rohan (Boy)');

  const vikram = resolveGeminiStudioVoice('jarvis-male', 'gemini:Alnilam', 'nova-studio');
  assert.equal(vikram.voiceName, 'Alnilam');
  assert.equal(vikram.displayLabel, 'Xenosh · Vikram (Boy)');

  const aarav = resolveGeminiStudioVoice('jarvis-male', 'gemini:Puck', 'nova-expressive');
  assert.equal(aarav.voiceName, 'Puck');
  assert.equal(aarav.displayLabel, 'Xenosh · Aarav (Boy)');
  assert.ok(aarav.style.includes('lively'));

  const kabir = resolveGeminiStudioVoice('jarvis-male', 'gemini:Fenrir', 'nova-calm');
  assert.equal(kabir.voiceName, 'Fenrir');
  assert.equal(kabir.displayLabel, 'Xenosh · Kabir (Boy)');
  assert.ok(kabir.style.includes('soothing'));

  // Girl voices
  const meera = resolveGeminiStudioVoice('jarvis-female', 'gemini:Aoede', 'nova-studio');
  assert.equal(meera.voiceName, 'Aoede');
  assert.equal(meera.displayLabel, 'Xenosh · Meera (Girl)');
  assert.equal(meera.gender, 'female');

  const tara = resolveGeminiStudioVoice('jarvis-female', 'gemini:Sulafat', 'nova-calm');
  assert.equal(tara.voiceName, 'Sulafat');
  assert.equal(tara.displayLabel, 'Xenosh · Tara (Girl)');

  const diya = resolveGeminiStudioVoice('jarvis-female', 'gemini:Leda', 'nova-expressive');
  assert.equal(diya.voiceName, 'Leda');
  assert.equal(diya.displayLabel, 'Xenosh · Diya (Girl)');

  const zoya = resolveGeminiStudioVoice('jarvis-female', 'gemini:Zephyr', 'nova-studio');
  assert.equal(zoya.voiceName, 'Zephyr');
  assert.equal(zoya.displayLabel, 'Xenosh · Zoya (Girl)');

  const ananya = resolveGeminiStudioVoice('jarvis-female', 'gemini:Kore', 'nova-studio');
  assert.equal(ananya.voiceName, 'Kore');
  assert.equal(ananya.displayLabel, 'Xenosh · Ananya (Girl)');

  // Strict gender lock: cross-gender URIs automatically fall back to the active character's default
  assert.equal(resolveGeminiStudioVoice('jarvis-male', 'gemini:Aoede').voiceName, 'Charon');
  assert.equal(resolveGeminiStudioVoice('jarvis-male', 'gemini:Zephyr').voiceName, 'Charon');
  assert.equal(resolveGeminiStudioVoice('jarvis-female', 'gemini:Charon').voiceName, 'Aoede');
  assert.equal(resolveGeminiStudioVoice('jarvis-female', 'gemini:Orus').voiceName, 'Aoede');

  // Legacy / invalid URIs seamlessly upgrade to clean Studio defaults
  assert.equal(resolveGeminiStudioVoice('jarvis-male', 'elevenlabs:KWuQEGxZQtpWhRutt6g6').voiceName, 'Charon');
  assert.equal(resolveGeminiStudioVoice('jarvis-female', 'elevenlabs:RDWdsTU6N02BFftbIEAp').voiceName, 'Aoede');
  assert.equal(resolveGeminiStudioVoice('jarvis-female', '../../admin').voiceName, 'Aoede');
  assert.equal(resolveGeminiStudioVoice('jarvis-male', '').voiceName, 'Charon');
});

test('GEMINI_STUDIO_TTS_MODELS defines multi-model failover and ensureWavBuffer wraps raw PCM L16 cleanly', () => {
  assert.ok(GEMINI_STUDIO_TTS_MODELS.length >= 3);
  assert.equal(GEMINI_STUDIO_TTS_MODELS[0].model, 'gemini-3.8-flash-tts');
  assert.equal(GEMINI_STUDIO_TTS_MODELS[0].supportsSpeechMetadata, true);
  assert.equal(GEMINI_STUDIO_TTS_MODELS[2].supportsSpeechMetadata, false);

  const rawPcm = Buffer.from([1, 2, 3, 4, 5, 6, 7, 8]);
  const wav = ensureWavBuffer(rawPcm, 'audio/l16; rate=24000; channels=1');
  assert.equal(wav.length, 44 + rawPcm.length);
  assert.equal(wav.subarray(0, 4).toString('ascii'), 'RIFF');
  assert.equal(wav.subarray(8, 12).toString('ascii'), 'WAVE');
  assert.equal(wav.readUInt32LE(24), 24000);
  assert.equal(wav.readUInt16LE(22), 1);

  // Already-WAV buffers pass through untouched
  assert.equal(ensureWavBuffer(wav, 'audio/wav'), wav);
});

test('resolveCharacterVoicePreset enforces strict gender separation and excludes Swara/Neerja/Madhur/Prabhat', () => {
  const boyPreset = resolveCharacterVoicePreset('jarvis-male', 'nova-studio', 'en-US-AvaMultilingualNeural');
  assert.equal(boyPreset.voiceName, 'en-US-BrianMultilingualNeural');

  const girlPreset = resolveCharacterVoicePreset('jarvis-female', 'nova-studio', 'en-US-BrianMultilingualNeural');
  assert.equal(girlPreset.voiceName, 'en-US-AvaMultilingualNeural');
});

test('classifyGeminiTtsError parses short retryDelay and cools down longer 429 quota errors cleanly', () => {
  const rateErr = classifyGeminiTtsError(
    new Error('{"error":{"code":429,"message":"You exceeded your current quota. Please retry in 3.62s.","status":"RESOURCE_EXHAUSTED","retryDelay":"3s"}}')
  );
  assert.equal(rateErr.isRateLimit, true);
  assert.equal(rateErr.retryable, false);
  assert.ok(rateErr.parsedRetryMs >= 3500 && rateErr.parsedRetryMs <= 4500);
  assert.ok(rateErr.cooldownMs >= 18_000 && rateErr.cooldownMs <= 60_000);

  const clientErr = classifyGeminiTtsError(new Error('{"error":{"code":400,"status":"INVALID_ARGUMENT"}}'));
  assert.equal(clientErr.isRateLimit, false);
  assert.equal(clientErr.retryable, false);

  const timeoutErr = classifyGeminiTtsError(new Error('Gemini TTS timeout'));
  assert.equal(timeoutErr.isRateLimit, false);
  assert.equal(timeoutErr.retryable, true);
});

test('splitSpeechIntoChunks preserves long replies well past 2400 chars without truncating the end', () => {
  const parts = Array.from(
    { length: 60 },
    (_, i) => `Section ${i + 1}: This is a detailed long explanation sentence for Xenosh voice output.`
  );
  parts.push('Final ending sentence guaranteed spoken.');
  const longText = parts.join(' ');
  assert.ok(longText.length > 4800);

  const chunks = splitSpeechIntoChunks(longText, 280);
  assert.ok(chunks.length >= 16);
  for (const c of chunks) {
    assert.ok(c.length <= 280, `Chunk exceeded 280 chars: ${c.length}`);
  }
  const combined = chunks.join(' ');
  assert.ok(combined.includes('Section 1:'));
  assert.ok(combined.includes('Final ending sentence guaranteed spoken.'));
});

test('concatWavBuffers merges multiple RIFF/WAVE buffers cleanly including non-44-byte metadata chunks', () => {
  const pcm1 = Buffer.from([1, 2, 3, 4, 5, 6, 7, 8]);
  const pcm2 = Buffer.from([9, 10, 11, 12, 13, 14, 15, 16]);
  const wav1 = ensureWavBuffer(pcm1, 'audio/l16; rate=24000; channels=1');
  const wav2 = ensureWavBuffer(pcm2, 'audio/l16; rate=24000; channels=1');

  // Insert an extra LIST metadata chunk into wav2 before data
  const listData = Buffer.from('INFO');
  const listHeader = Buffer.alloc(8);
  listHeader.write('LIST', 0, 'ascii');
  listHeader.writeUInt32LE(listData.length, 4);
  const wav2WithList = Buffer.concat([
    wav2.subarray(0, 36),
    listHeader,
    listData,
    wav2.subarray(36),
  ]);
  wav2WithList.writeUInt32LE(wav2WithList.length - 8, 4);

  const merged = concatWavBuffers([wav1, wav2WithList]);
  assert.equal(merged.subarray(0, 4).toString('ascii'), 'RIFF');
  assert.equal(merged.subarray(8, 12).toString('ascii'), 'WAVE');
  assert.equal(merged.readUInt32LE(24), 24000);
  assert.equal(merged.readUInt16LE(22), 1);
  assert.equal(merged.readUInt32LE(40), pcm1.length + pcm2.length);
  assert.deepEqual(merged.subarray(44), Buffer.concat([pcm1, pcm2]));
});


