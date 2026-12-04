import test from 'node:test';
import assert from 'node:assert/strict';
import {
  sanitizeWhisperTranscript,
  extensionForAudioMime,
  hasOnlySilentWhisperSegments,
} from './transcribeHelper.ts';

test('sanitizeWhisperTranscript removes silence artifacts and preserves real speech', () => {
  assert.equal(sanitizeWhisperTranscript('Thank you.'), '');
  assert.equal(sanitizeWhisperTranscript('  [Music]  '), '');
  assert.equal(sanitizeWhisperTranscript('Thanks for watching.'), '');
  assert.equal(sanitizeWhisperTranscript('धन्यवाद।'), '');
  assert.equal(sanitizeWhisperTranscript('NOVA, Jarvis, Jagjit.'), '');
  assert.equal(
    sanitizeWhisperTranscript('  EDITH WhatsApp par message bhejo  '),
    'EDITH WhatsApp par message bhejo'
  );
  assert.equal(
    sanitizeWhisperTranscript('Aaj mausam kaisa hai'),
    'Aaj mausam kaisa hai'
  );
});

test('hasOnlySilentWhisperSegments rejects high no_speech_prob noise clips while keeping real speech', () => {
  assert.equal(
    hasOnlySilentWhisperSegments([{ no_speech_prob: 0.85, avg_logprob: -0.9, text: 'hello' }]),
    true
  );
  assert.equal(
    hasOnlySilentWhisperSegments([{ no_speech_prob: 0.12, avg_logprob: -0.25, text: 'kya haal hai' }]),
    false
  );
});

test('extensionForAudioMime maps browser recording mime types accurately', () => {
  assert.equal(extensionForAudioMime('audio/webm;codecs=opus'), 'webm');
  assert.equal(extensionForAudioMime('audio/mp4'), 'm4a');
  assert.equal(extensionForAudioMime('audio/ogg;codecs=opus'), 'ogg');
  assert.equal(extensionForAudioMime(undefined), 'webm');
});
