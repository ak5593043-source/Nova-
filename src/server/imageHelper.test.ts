import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeImageGenTask } from './imageHelper.ts';

test('detects Hinglish image creation requests naturally without extra buttons', () => {
  const res = analyzeImageGenTask([{ role: 'user', content: 'ek cute cat ki image banao sunset me' }]);
  assert.equal(res.isImageGen, true);
  assert.equal(res.isEdit, false);
  assert.equal(res.model, 'gemini-3.1-flash-lite-image');
  assert.equal(res.aspectRatio, '1:1');
});

test('detects English draw/generate image requests with landscape 16:9 aspect ratio', () => {
  const res = analyzeImageGenTask([
    { role: 'user', content: 'Create a cinematic YouTube thumbnail image of a futuristic city in 16:9' },
  ]);
  assert.equal(res.isImageGen, true);
  assert.equal(res.aspectRatio, '16:9');
  assert.equal(res.model, 'gemini-3.1-flash-lite-image');
});

test('detects 4K high-resolution upgrade to gemini-nano-banana-2.1 and 9:16 phone wallpaper', () => {
  const res = analyzeImageGenTask([
    { role: 'user', content: 'Generate a 4K phone wallpaper image of mountains at night' },
  ]);
  assert.equal(res.isImageGen, true);
  assert.equal(res.model, 'gemini-nano-banana-2.1');
  assert.equal(res.imageSize, '4K');
  assert.equal(res.aspectRatio, '9:16');
});

test('detects image editing when user attaches an image and requests modification', () => {
  const res = analyzeImageGenTask(
    [{ role: 'user', content: 'is photo ka background change karo aur beach laga do' }],
    true
  );
  assert.equal(res.isImageGen, true);
  assert.equal(res.isEdit, true);
});

test('does NOT false-trigger on PDF creation, coding, or image OCR/analysis', () => {
  assert.equal(
    analyzeImageGenTask([{ role: 'user', content: 'math formulas ka PDF banao' }]).isImageGen,
    false
  );
  assert.equal(
    analyzeImageGenTask([{ role: 'user', content: 'Write React code for an image gallery component' }]).isImageGen,
    false
  );
  assert.equal(
    analyzeImageGenTask([{ role: 'user', content: 'is image me kya likha hai solve karo' }], true).isImageGen,
    false
  );
});
