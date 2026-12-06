import test from 'node:test';
import assert from 'node:assert/strict';
import { applyLocalVoicePrecision, refineVoiceTranscriptWithAI } from './voicePrecision.ts';

test('applyLocalVoicePrecision repairs common phonetic Hinglish/tech ASR slips and stutters', () => {
  assert.equal(
    applyLocalVoicePrecision('nobah ka auto voice presizing on karo aur fire base login thik karo'),
    'NOVA ka auto voice precision on karo aur Firebase login thik karo'
  );
  assert.equal(
    applyLocalVoicePrecision('haan haan haan 11 lab se tara voice connect karo'),
    'haan ElevenLabs se tara voice connect karo'
  );
  assert.equal(
    applyLocalVoicePrecision('keybord khule to chat bar upar aaye'),
    'keyboard khule to chat bar upar aaye'
  );
});

test('refineVoiceTranscriptWithAI accepts valid AI transcript repair and rejects assistant answers', async () => {
  const goodGroq = {
    chat: {
      completions: {
        create: async () => ({
          choices: [{ message: { content: 'Mera Firebase account login nahi ho raha hai' } }],
        }),
      },
    },
  };

  const refined = await refineVoiceTranscriptWithAI({
    rawText: 'Mera fire base akount log in nahi ho raha hai',
    language: 'hinglish',
    groq: goodGroq,
  });
  assert.equal(refined.text, 'Mera Firebase account login nahi ho raha hai');
  assert.equal(refined.precisionApplied, true);

  const chattyGroq = {
    chat: {
      completions: {
        create: async () => ({
          choices: [
            {
              message: {
                content: 'Sure! Here is the corrected transcript: something completely long and explanatory that tries to answer the user.',
              },
            },
          ],
        }),
      },
    },
  };

  const safeFallback = await refineVoiceTranscriptWithAI({
    rawText: 'pythan code likho',
    language: 'hinglish',
    groq: chattyGroq,
  });
  assert.equal(safeFallback.text, 'Python code likho');
});
