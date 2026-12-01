import test from 'node:test';
import assert from 'node:assert/strict';
import { generateTitleFromMessage, createNewConversation, loadSettings } from './storage.ts';
import { DEFAULT_SETTINGS } from '../types/chat.ts';

test('generateTitleFromMessage generates clean, concise conversation titles', () => {
  assert.equal(generateTitleFromMessage(''), 'New Conversation');
  assert.equal(generateTitleFromMessage('Hi NOVA'), 'New Conversation');
  assert.equal(
    generateTitleFromMessage('Hello NOVA, what is the weather today?'),
    'The Weather Today'
  );

  const longText =
    'This is a very long question that exceeds forty characters and should be truncated cleanly';
  const title = generateTitleFromMessage(longText);
  assert.ok(title.length > 0 && title.length <= 42);

  const markdownText = '### How does React state work?';
  assert.equal(generateTitleFromMessage(markdownText), 'How Does React State Work');
});

test('createNewConversation returns valid schema with default flags (unlocked, unarchived)', () => {
  const convCustom = createNewConversation('qwen/qwen3-32b');
  assert.ok(convCustom.id.startsWith('conv_'));
  assert.equal(convCustom.title, 'New Conversation');
  assert.equal(convCustom.model, 'qwen/qwen3-32b');
  assert.equal(convCustom.locked, false);
  assert.equal(convCustom.archived, false);
  assert.deepEqual(convCustom.messages, []);

  const convDefault = createNewConversation();
  assert.equal(convDefault.model, DEFAULT_SETTINGS.model);
  assert.equal(convDefault.model, 'auto');
});

test('loadSettings migrates legacy voiceTone, model defaults, and legacy memories cleanly to NOVA', () => {
  const prevStorage = (globalThis as any).localStorage;
  const mem = new Map<string, string>();
  (globalThis as any).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => mem.set(k, v),
    removeItem: (k: string) => mem.delete(k),
  };

  try {
    mem.set(
      'jarvis_settings_v1',
      JSON.stringify({
        voiceTone: 'commanding-deep',
        model: 'llama-3.1-8b-instant',
        memories: ['Always explain in Hinglish'],
      })
    );
    const loaded = loadSettings();
    assert.equal(loaded.voiceTone, 'nova-studio');
    assert.equal(loaded.theme, 'dark');
    assert.equal(loaded.model, 'auto');
    assert.equal(loaded.routingMode, 'auto');
    assert.equal(loaded.reasoningMode, 'balanced');
    assert.equal(loaded.smartMemories.length, 1);
    assert.equal(loaded.smartMemories[0].content, 'Always explain in Hinglish');
  } finally {
    (globalThis as any).localStorage = prevStorage;
  }
});
