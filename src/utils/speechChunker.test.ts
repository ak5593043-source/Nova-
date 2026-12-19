import test from 'node:test';
import assert from 'node:assert/strict';
import {
  sanitizeSpeechText,
  splitTextForSpeech,
  findSafeStreamingScanEnd,
} from './speechChunker.ts';

test('sanitizeSpeechText removes closed protocol tags mid-reply without losing trailing text', () => {
  const input =
    'Namaste Jagjit! [ACTION:{"type":"open_notes"}] Uske baad yeh important paragraph zaroor bolna hai. [FOLLOWUPS:["Aage batao","Short summary"]]';
  const cleaned = sanitizeSpeechText(input);
  assert.equal(cleaned.includes('ACTION'), false);
  assert.equal(cleaned.includes('FOLLOWUPS'), false);
  assert.equal(cleaned.includes('Namaste Jagjit!'), true);
  assert.equal(cleaned.includes('Uske baad yeh important paragraph zaroor bolna hai.'), true);
});

test('splitTextForSpeech splits very long Hindi/Hinglish/English replies with zero dropped words', () => {
  const paragraphs = [];
  for (let i = 1; i <= 30; i++) {
    paragraphs.push(
      `Paragraph ${i}: Yeh ek bahut lamba jawab hai jo Xenosh ko bina kaate poora bolna chahiye. इसमें हिंदी वाक्य भी शामिल हैं ताकि हर भाषा सही से काम करे!`
    );
  }
  const longReply = paragraphs.join('\n\n');
  assert.ok(longReply.length > 4000, `Expected >4000 chars, got ${longReply.length}`);

  const chunks = splitTextForSpeech(longReply, {
    firstChunkMaxChars: 340,
    maxChunkChars: 420,
  });

  assert.ok(chunks.length >= 10);
  assert.ok(chunks[0].length <= 340, `First chunk too long: ${chunks[0].length}`);
  for (const c of chunks) {
    assert.ok(c.length <= 420, `Chunk too long: ${c.length}`);
  }

  const joined = chunks.join(' ');
  for (let i = 1; i <= 30; i++) {
    assert.ok(joined.includes(`Paragraph ${i}:`), `Missing Paragraph ${i}`);
  }
  assert.equal(joined.includes('इसमें हिंदी वाक्य भी शामिल हैं'), true);
});

test('splitTextForSpeech splits long punctuation-free wall of words for browser <=165 char safety', () => {
  const longRunOn = Array.from({ length: 120 }, (_, i) => `word${i + 1}`).join(' ');
  const chunks = splitTextForSpeech(longRunOn, {
    firstChunkMaxChars: 140,
    maxChunkChars: 165,
  });
  assert.ok(chunks.length >= 5);
  assert.ok(chunks[0].length <= 140);
  for (const c of chunks) {
    assert.ok(c.length <= 165, `Browser chunk exceeded 165 chars: ${c.length}`);
  }
  const joined = chunks.join(' ');
  assert.equal(joined.includes('word1 '), true);
  assert.equal(joined.includes('word120'), true);
});

test('splitTextForSpeech splits a single giant unbroken token without crashing or truncating', () => {
  const token = 'a'.repeat(500);
  const chunks = splitTextForSpeech(token, {
    firstChunkMaxChars: 140,
    maxChunkChars: 165,
  });
  assert.ok(chunks.length >= 3);
  assert.equal(chunks.join(''), token);
});

test('findSafeStreamingScanEnd pauses on unclosed trailing tag but advances past closed mid-reply tag', () => {
  const withClosedTag =
    'Pehla part. [PROMPT_BOX:{"title":"Test","prompt":"Hi"}] Doosra part poora bolo.';
  assert.equal(
    findSafeStreamingScanEnd(withClosedTag, 0, false),
    withClosedTag.length
  );

  const withUnclosedTag = 'Pehla part. [FOLLOWUPS:["Next';
  assert.equal(
    findSafeStreamingScanEnd(withUnclosedTag, 0, false),
    withUnclosedTag.indexOf('[FOLLOWUPS:')
  );

  const withPartialBracket = 'Pehla part. [PRO';
  assert.equal(
    findSafeStreamingScanEnd(withPartialBracket, 0, false),
    withPartialBracket.indexOf('[PRO')
  );
});
