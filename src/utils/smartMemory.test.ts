import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  containsSensitiveInfo,
  upsertSmartMemory,
  extractCandidateMemoryFromMessage,
  extractLearnedLanguagePreference,
  upsertLearnedLanguageMemory,
  retrieveRelevantMemories,
  retrieveRelevantPastChatContext,
} from './smartMemory.ts';
import type { Conversation, SmartMemoryItem } from '../types/chat.ts';

describe('Smart Memory 2.0', () => {
  it('blocks sensitive information (passwords, API keys, card numbers, OTPs, Aadhaar)', () => {
    assert.equal(containsSensitiveInfo('My password is SuperSecret123'), true);
    assert.equal(containsSensitiveInfo('Use key sk-1234567890abcdefghijklmnop'), true);
    assert.equal(containsSensitiveInfo('Card 4532 1234 5678 9012'), true);
    assert.equal(containsSensitiveInfo('Aadhaar 1234 5678 9012'), true);
    assert.equal(containsSensitiveInfo('I prefer Hinglish explanations with concise bullets'), false);

    const res = upsertSmartMemory([], { content: 'My API key is gsk_abcdefghijklmnop123456' });
    assert.equal(res.action, 'rejected_sensitive');
    assert.equal(res.memories.length, 0);
  });

  it('automatically detects and merges duplicate or near-duplicate memories', () => {
    const r1 = upsertSmartMemory([], {
      content: 'Always reply in Hinglish with clear step-by-step explanations',
      category: 'instruction',
    });
    assert.equal(r1.action, 'added');
    assert.equal(r1.memories.length, 1);

    const r2 = upsertSmartMemory(r1.memories, {
      content: 'Always reply in Hinglish with clear step-by-step explanations and examples',
      category: 'instruction',
    });
    assert.equal(r2.action, 'merged');
    assert.equal(r2.memories.length, 1);
    assert.match(r2.memories[0].content, /examples/);
  });

  it('extracts explicit user instructions, projects, and names without extra LLM calls', () => {
    const m1 = extractCandidateMemoryFromMessage('Remember that I am preparing for JEE Advanced physics');
    assert.ok(m1);
    assert.equal(m1?.content, 'I am preparing for JEE Advanced physics');

    const m2 = extractCandidateMemoryFromMessage('Always reply in simple Hinglish');
    assert.ok(m2);
    assert.equal(m2?.category, 'instruction');

    const m3 = extractCandidateMemoryFromMessage('Mera naam Aarav hai');
    assert.ok(m3);
    assert.equal(m3?.content, "User's name is Aarav");

    const m4 = extractCandidateMemoryFromMessage('Remember my password is secret999');
    assert.equal(m4, null);
  });

  it('ranks pinned and query-relevant memories ahead of unrelated facts', () => {
    const now = Date.now();
    const list: SmartMemoryItem[] = [
      { id: '1', content: 'Likes cricket matches on Sunday', category: 'fact', pinned: false, createdAt: now, updatedAt: now },
      { id: '2', content: 'Building a React and TypeScript Android WebView app called NOVA', category: 'project', pinned: false, createdAt: now, updatedAt: now },
      { id: '3', content: 'User prefers concise Hindi answers', category: 'style', pinned: true, createdAt: now, updatedAt: now },
    ];

    const relevant = retrieveRelevantMemories(list, 'Help me optimize my React TypeScript Android app', 2);
    assert.equal(relevant.length, 2);
    assert.equal(relevant[0].id, '3'); // pinned first
    assert.equal(relevant[1].id, '2'); // query-relevant project second
  });

  it('retrieves relevant past chat context while strictly excluding active, locked, and archived chats', () => {
    const convs: Conversation[] = [
      {
        id: 'active',
        title: 'Firebase Firestore rules',
        messages: [{ id: 'm1', role: 'user', content: 'Fix Firebase Firestore rules', timestamp: 1 }],
        createdAt: 1,
        updatedAt: 1,
      },
      {
        id: 'locked_chat',
        title: 'Firebase Firestore secrets',
        locked: true,
        messages: [{ id: 'm2', role: 'user', content: 'Private Firebase Firestore secrets', timestamp: 2 }],
        createdAt: 2,
        updatedAt: 2,
      },
      {
        id: 'archived_chat',
        title: 'Old Firebase Firestore migration',
        archived: true,
        messages: [{ id: 'm3', role: 'user', content: 'Old Firebase Firestore migration notes', timestamp: 3 }],
        createdAt: 3,
        updatedAt: 3,
      },
      {
        id: 'past_project',
        title: 'Firebase Firestore Cloud Sync',
        messages: [{ id: 'm4', role: 'user', content: 'How should we structure Firebase Firestore rules for Smart Memory?', timestamp: 4 }],
        createdAt: 4,
        updatedAt: 4,
      },
    ];

    const snippets = retrieveRelevantPastChatContext(convs, 'active', 'Update Firebase Firestore rules for memory sync');
    assert.equal(snippets.length, 1);
    assert.match(snippets[0], /Firebase Firestore Cloud Sync/);
  });

  it('preserves long multi-paragraph personalization instructions and memories in full without 300/2000 char truncation', async () => {
    const longParagraphs = Array.from(
      { length: 40 },
      (_, idx) => `Rule ${idx + 1}: Always explain physics, math, and software design clearly in Hinglish with formulas.`
    ).join('\n\n');
    assert.ok(longParagraphs.length > 3500);

    const res = upsertSmartMemory([], {
      content: longParagraphs,
      category: 'instruction',
    });
    assert.equal(res.action, 'added');
    assert.equal(res.saved?.content, longParagraphs);
    assert.ok(res.saved?.content.includes('\n\n'));

    const { buildCloudUserProfileFields, buildCloudMemoryFields } = await import('./cloudSync.ts');
    const { DEFAULT_SETTINGS } = await import('../types/chat.ts');
    const hugeInstructions = Array.from(
      { length: 120 },
      (_, idx) => `Personalization block ${idx + 1}: Keep responses structured, empathetic, and technically rigorous.`
    ).join('\n');
    assert.ok(hugeInstructions.length > 10000);

    const profileFields = buildCloudUserProfileFields(
      { uid: 'user123', email: 'u@example.com', displayName: 'User' },
      {
        ...DEFAULT_SETTINGS,
        customInstructions: hugeInstructions,
        smartMemories: res.memories,
      }
    );
    assert.equal(profileFields.customInstructions, hugeInstructions);
    assert.equal(profileFields.memories[0], longParagraphs);

    const memDoc = buildCloudMemoryFields(res.saved!, 'user123');
    assert.equal(memDoc.content, longParagraphs);
  });

  it('auto-learns persistent language preference from Hinglish, English, and Hindi chat messages while ignoring one-off translations', () => {
    const en1 = extractLearnedLanguagePreference('Mujhse English mein baat karna');
    assert.equal(en1?.language, 'en');

    const en2 = extractLearnedLanguagePreference('Talk to me in English from now on');
    assert.equal(en2?.language, 'en');

    const hi1 = extractLearnedLanguagePreference('मुझसे हिंदी में बात करना');
    assert.equal(hi1?.language, 'hi');

    const hi2 = extractLearnedLanguagePreference('Ab se Hindi me reply dena');
    assert.equal(hi2?.language, 'hi');

    const hg1 = extractLearnedLanguagePreference('Hinglish mein baat karo');
    assert.equal(hg1?.language, 'hinglish');

    const auto1 = extractLearnedLanguagePreference('Auto language kar do');
    assert.equal(auto1?.language, 'auto');

    // False-positive guards: one-off translation or essay requests must NOT change user's global talk language
    assert.equal(extractLearnedLanguagePreference('Translate this paragraph into English please'), null);
    assert.equal(extractLearnedLanguagePreference('Write an essay on climate change in English'), null);

    // Pinned language memory cleanly replaces an earlier conflicting language preference
    const first = upsertLearnedLanguageMemory([], en1!);
    assert.equal(first.memories.length, 1);
    assert.equal(first.memories[0].pinned, true);
    assert.match(first.memories[0].content, /English/i);

    const second = upsertLearnedLanguageMemory(first.memories, hi1!);
    assert.equal(second.memories.length, 1);
    assert.equal(second.memories[0].pinned, true);
    assert.match(second.memories[0].content, /Hindi/i);
  });
});
