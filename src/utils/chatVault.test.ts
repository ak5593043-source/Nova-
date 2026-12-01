import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isValidChatPin,
  hashChatPin,
  verifyChatPin,
  isValidSecurityQuestion,
  isValidSecurityAnswer,
  normalizeSecurityAnswer,
  hashSecurityAnswer,
  verifySecurityAnswer,
  verifyVaultAccess,
  filterSidebarConversations,
  countSidebarBuckets,
} from './chatVault.ts';
import type { Conversation } from '../types/chat.ts';

test('isValidChatPin validates 4 to 6 digit numeric PINs only', () => {
  assert.equal(isValidChatPin('1234'), true);
  assert.equal(isValidChatPin('004219'), true);
  assert.equal(isValidChatPin('123'), false);
  assert.equal(isValidChatPin('1234567'), false);
  assert.equal(isValidChatPin('12ab'), false);
});

test('hashChatPin and verifyChatPin protect and match PINs deterministically', () => {
  const hashed = hashChatPin('4821');
  assert.ok(hashed.startsWith('nv1_'));
  assert.equal(hashed.includes('4821'), false);
  assert.equal(verifyChatPin('4821', hashed), true);
  assert.equal(verifyChatPin('9999', hashed), false);
  assert.equal(verifyChatPin('4821', ''), false);
});

test('Security Question validation, normalization, salted hashing, and verification work reliably', () => {
  assert.equal(isValidSecurityQuestion('What is my pet name?'), true);
  assert.equal(isValidSecurityQuestion('abc'), false);
  assert.equal(isValidSecurityAnswer('Bruno'), true);
  assert.equal(isValidSecurityAnswer('a'), false);
  assert.equal(normalizeSecurityAnswer('  My   Best  Friend  '), 'my best friend');

  const answerHash = hashSecurityAnswer('  Sheru  The Dog ');
  assert.ok(answerHash.startsWith('nvq1_'));
  assert.equal(answerHash.toLowerCase().includes('sheru'), false);
  assert.equal(verifySecurityAnswer('sheru the dog', answerHash), true);
  assert.equal(verifySecurityAnswer('  SHERU   THE   DOG ', answerHash), true);
  assert.equal(verifySecurityAnswer('wrong answer', answerHash), false);
  assert.equal(verifySecurityAnswer('sheru the dog', ''), false);
});

test('filterSidebarConversations separates Active and Archived chats and hides locked message content in search', () => {
  const sample: Conversation[] = [
    {
      id: 'c1',
      title: 'Project Ideas',
      createdAt: 100,
      updatedAt: 300,
      messages: [{ id: 'm1', role: 'user', content: 'Build a startup roadmap', timestamp: 300 }],
      archived: false,
      locked: false,
    },
    {
      id: 'c2',
      title: 'Private Diary',
      createdAt: 150,
      updatedAt: 400,
      messages: [{ id: 'm2', role: 'user', content: 'My secret bank pin details', timestamp: 400 }],
      archived: false,
      locked: true,
    },
    {
      id: 'c3',
      title: 'Old Notes',
      createdAt: 50,
      updatedAt: 200,
      messages: [{ id: 'm3', role: 'user', content: 'Archived chemistry syllabus', timestamp: 200 }],
      archived: true,
      locked: false,
    },
  ];

  const buckets = countSidebarBuckets(sample);
  assert.deepEqual(buckets, { activeCount: 2, archivedCount: 1, lockedCount: 1 });

  const activeList = filterSidebarConversations(sample, 'active', '');
  assert.deepEqual(
    activeList.map((c) => c.id),
    ['c2', 'c1']
  );

  const archivedList = filterSidebarConversations(sample, 'archived', '');
  assert.deepEqual(
    archivedList.map((c) => c.id),
    ['c3']
  );

  // Searching a locked message body must NOT leak while locked
  const lockedSearch = filterSidebarConversations(sample, 'active', 'secret bank');
  assert.equal(lockedSearch.length, 0);

  // Once unlocked in session, searching its body succeeds
  const unlockedSearch = filterSidebarConversations(sample, 'active', 'secret bank', new Set(['c2']));
  assert.deepEqual(
    unlockedSearch.map((c) => c.id),
    ['c2']
  );
});

test('verifyVaultAccess protects Smart Memory behind PIN or Security Question verification', () => {
  const pinHash = hashChatPin('7391');
  const answerHash = hashSecurityAnswer('Mumbai');

  // Wrong PIN must be rejected
  const wrongPin = verifyVaultAccess({ method: 'pin', pin: '0000', pinHash, answerHash });
  assert.equal(wrongPin.ok, false);
  assert.ok(wrongPin.error);

  // Correct PIN unlocks memory vault
  const rightPin = verifyVaultAccess({ method: 'pin', pin: '7391', pinHash, answerHash });
  assert.equal(rightPin.ok, true);

  // Wrong Security Question answer must be rejected
  const wrongAns = verifyVaultAccess({
    method: 'security-question',
    answer: 'Delhi',
    pinHash,
    answerHash,
  });
  assert.equal(wrongAns.ok, false);

  // Case-insensitive Security Question answer unlocks memory vault
  const rightAns = verifyVaultAccess({
    method: 'security-question',
    answer: '  MUMBAI ',
    pinHash,
    answerHash,
  });
  assert.equal(rightAns.ok, true);
});
