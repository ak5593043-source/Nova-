import test from 'node:test';
import assert from 'node:assert/strict';
import { enhanceConversationBoldMarkdown } from './boldMarkdownEnhancer.ts';

test('enhanceConversationBoldMarkdown bolds unbolded bullet and numbered point lead-ins', () => {
  const input = [
    '## **Main Plan**',
    '- Universal Personalization: Adapts to language and preferences.',
    '1. Smart Memory — Keeps context separate per user.',
    '- **Already Bold:** Left untouched.',
  ].join('\n');

  const result = enhanceConversationBoldMarkdown(input);
  assert.ok(result.includes('## Main Plan'));
  assert.ok(result.includes('- **Universal Personalization:** Adapts to language and preferences.'));
  assert.ok(result.includes('1. **Smart Memory** — Keeps context separate per user.'));
  assert.ok(result.includes('- **Already Bold:** Left untouched.'));
});

test('enhanceConversationBoldMarkdown bolds important callouts in English and Hindi', () => {
  const input = 'Important: Always double check dates.\nमहत्वपूर्ण: सही जानकारी जरूरी है।';
  const result = enhanceConversationBoldMarkdown(input);
  assert.ok(result.includes('**Important:** Always double check dates.'));
  assert.ok(result.includes('**महत्वपूर्ण:** सही जानकारी जरूरी है।'));
});

test('enhanceConversationBoldMarkdown never mutates code blocks, URLs, timestamps, or math', () => {
  const input = [
    '```ts',
    '- foo: bar',
    'Important: inside code',
    '```',
    '- https://example.com/docs',
    '- 10:30 AM meeting',
    '$$',
    'Important: inside math',
    '$$',
  ].join('\n');

  const result = enhanceConversationBoldMarkdown(input);
  assert.equal(result, input);
});
