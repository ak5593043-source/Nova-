import test from 'node:test';
import assert from 'node:assert/strict';
import {
  loadConversations,
  saveConversations,
  loadSettings,
  saveSettings,
} from './storage.ts';
import {
  saveSessionFile,
  getSessionFileById,
  findLatestSessionFiles,
  clearSessionFiles,
} from './sessionFileStore.ts';
import {
  upsertSmartMemory,
  retrieveRelevantMemories,
  retrieveRelevantPastChatContext,
} from './smartMemory.ts';
import {
  buildCloudMemoryFields,
  cloudDocToSmartMemory,
  mergeCloudAndLocalMemories,
} from './cloudSync.ts';
import {
  loadUserProjects,
  saveUserProjects,
  computeProjectHealth,
  generateProactiveInsights,
  summarizeOlderConversationMessages,
} from './projectIntelligence.ts';
import { DEFAULT_SETTINGS, type Conversation } from '../types/chat.ts';
import type { ProjectItem } from '../types/project.ts';

// Minimal deterministic in-memory localStorage mock for Node test runner
function installMockLocalStorage() {
  const store = new Map<string, string>();
  (globalThis as any).localStorage = {
    getItem: (key: string) => (store.has(key) ? store.get(key)! : null),
    setItem: (key: string, val: string) => {
      store.set(key, String(val));
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
    clear: () => {
      store.clear();
    },
  };
  return store;
}

test('Multi-user isolation: Alice and Bob have strictly isolated conversations, settings, memories, projects, and uploaded files', () => {
  installMockLocalStorage();
  clearSessionFiles();

  const aliceConv: Conversation = {
    id: 'conv_alice_1',
    title: 'Alice Private Health Notes',
    messages: [{ id: 'm1', role: 'user', content: 'My private blood report is normal', timestamp: 1000 }],
    createdAt: 1000,
    updatedAt: 1000,
    model: 'llama-3.3-70b-versatile',
  };
  const bobConv: Conversation = {
    id: 'conv_bob_1',
    title: 'Bob Startup Plan',
    messages: [{ id: 'm2', role: 'user', content: 'Pitch deck slides for investors', timestamp: 2000 }],
    createdAt: 2000,
    updatedAt: 2000,
    model: 'llama-3.3-70b-versatile',
  };

  saveConversations([aliceConv], 'alice_uid');
  saveConversations([bobConv], 'bob_uid');

  // Conversations strictly isolated across Alice, Bob, and Guest
  assert.deepEqual(
    loadConversations('alice_uid').map((c) => c.id),
    ['conv_alice_1']
  );
  assert.deepEqual(
    loadConversations('bob_uid').map((c) => c.id),
    ['conv_bob_1']
  );
  assert.equal(loadConversations(null).length, 0);

  // Projects strictly isolated across Alice, Bob, and Guest
  const aliceProject: ProjectItem = {
    id: 'proj_alice',
    name: 'Alice Thesis',
    description: 'Confidential biology research',
    status: 'active',
    tasks: [{ id: 't1', title: 'Draft chapter 1', status: 'todo', priority: 'high' }],
    milestones: [],
    notes: 'Private advisor feedback',
    createdAt: 1000,
    updatedAt: 1000,
  };
  saveUserProjects('alice_uid', [aliceProject]);
  assert.equal(loadUserProjects('alice_uid').length, 1);
  assert.equal(loadUserProjects('bob_uid').length, 0);
  assert.equal(loadUserProjects(null).length, 0);

  // Uploaded RAM files strictly isolated across accounts & wiped on logout/switch
  saveSessionFile({
    id: 'file_alice_1',
    name: 'alice-tax-return.pdf',
    mimeType: 'application/pdf',
    size: 2048,
    dataUrl: 'data:application/pdf;base64,QUxJQ0U=',
    textContent: 'Alice confidential tax income 12L',
    isPdf: true,
    isImage: false,
    uploadedAt: 1000,
    conversationId: 'conv_alice_1',
    accountId: 'alice_uid',
  });
  saveSessionFile({
    id: 'file_bob_1',
    name: 'bob-invoice.pdf',
    mimeType: 'application/pdf',
    size: 1024,
    dataUrl: 'data:application/pdf;base64,Qk9C',
    textContent: 'Bob vendor invoice 50k',
    isPdf: true,
    isImage: false,
    uploadedAt: 2000,
    conversationId: 'conv_bob_1',
    accountId: 'bob_uid',
  });

  // Bob cannot retrieve Alice's file by ID or via latest lookup
  assert.equal(getSessionFileById('file_alice_1', 'bob_uid'), undefined);
  assert.equal(getSessionFileById('file_alice_1', null), undefined);
  assert.equal(getSessionFileById('file_alice_1', 'alice_uid')?.name, 'alice-tax-return.pdf');

  const bobLatest = findLatestSessionFiles({ accountId: 'bob_uid', kind: 'any' });
  assert.equal(bobLatest.length, 1);
  assert.equal(bobLatest[0].id, 'file_bob_1');

  // Alice cannot accidentally read a different conversation's file when conversationId is specified
  assert.equal(
    findLatestSessionFiles({
      accountId: 'alice_uid',
      conversationId: 'conv_alice_new',
      kind: 'any',
    }).length,
    0
  );

  // Simulating account switch/logout clears all in-memory uploaded files immediately
  clearSessionFiles();
  assert.equal(getSessionFileById('file_alice_1', 'alice_uid'), undefined);
  assert.equal(findLatestSessionFiles({ accountId: 'bob_uid', kind: 'any' }).length, 0);
});

test('Smart Memory persistence survives logout, re-login, app restart, and cloud serialization round-trip', () => {
  installMockLocalStorage();

  // 1. Alice saves Smart Memories while logged in
  let memories = upsertSmartMemory([], {
    content: 'User prefers crisp Hinglish responses with bold headings',
    category: 'style',
    pinned: true,
  }).memories;
  memories = upsertSmartMemory(memories, {
    content: 'Building Xenosh Android AI assistant',
    category: 'project',
  }).memories;

  const aliceSettings = {
    ...DEFAULT_SETTINGS,
    language: 'hinglish' as const,
    smartMemories: memories,
    memories: memories.map((m) => m.content),
  };
  saveSettings(aliceSettings, 'alice_uid');

  // 2. Simulate logout (active account becomes guest / null)
  const guestSettings = loadSettings(null);
  assert.equal(guestSettings.smartMemories?.length ?? 0, 0);

  // 3. Simulate app restart & re-login as Alice
  const reloadedAlice = loadSettings('alice_uid');
  assert.equal(reloadedAlice.language, 'hinglish');
  assert.equal(reloadedAlice.smartMemories?.length, 2);
  assert.ok(
    reloadedAlice.smartMemories?.some((m) => m.content.includes('Xenosh Android AI assistant'))
  );

  // 4. Verify cloud Firestore serialization & merge round-trip preserves memory fidelity
  const firstMem = reloadedAlice.smartMemories![0];
  const cloudPayload = buildCloudMemoryFields(firstMem, 'alice_uid');
  assert.equal(cloudPayload.userId, 'alice_uid');
  const hydrated = cloudDocToSmartMemory(cloudPayload);
  assert.equal(hydrated.content, firstMem.content);
  assert.equal(hydrated.pinned, firstMem.pinned);

  const mergedAfterLogin = mergeCloudAndLocalMemories([hydrated], reloadedAlice.smartMemories || []);
  assert.ok(mergedAfterLogin.length >= 2);
  assert.ok(mergedAfterLogin.some((m) => m.id === hydrated.id && m.content === firstMem.content));
});

test('Upgraded context retrieval ranks phrase matches & project intent, recalls assistant outcomes, and excludes locked chats', () => {
  const now = Date.now();
  const memories = [
    {
      id: 'm1',
      content: 'Favorite coffee is South Indian filter coffee',
      category: 'preference' as const,
      pinned: false,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'm2',
      content: 'Working on Xenosh voice mode speed optimization with Groq whisper turbo',
      category: 'project' as const,
      pinned: false,
      createdAt: now,
      updatedAt: now,
    },
  ];

  const ranked = retrieveRelevantMemories(memories, 'Xenosh voice mode project speed kaise badhaye?');
  assert.equal(ranked[0].id, 'm2');

  const convs: Conversation[] = [
    {
      id: 'conv_active',
      title: 'Current chat',
      messages: [{ id: 'a1', role: 'user', content: 'Current question', timestamp: now }],
      createdAt: now,
      updatedAt: now,
      model: 'llama-3.3-70b-versatile',
    },
    {
      id: 'conv_locked',
      title: 'Locked Xenosh Secrets',
      locked: true,
      messages: [
        { id: 'l1', role: 'user', content: 'Xenosh voice mode architecture secret', timestamp: now },
        { id: 'l2', role: 'assistant', content: 'Never reveal locked conversation data.', timestamp: now },
      ],
      createdAt: now,
      updatedAt: now,
      model: 'llama-3.3-70b-versatile',
    },
    {
      id: 'conv_past',
      title: 'Xenosh Voice Mode Tuning',
      messages: [
        { id: 'p1', role: 'user', content: 'How can we make Xenosh voice mode faster?', timestamp: now },
        {
          id: 'p2',
          role: 'assistant',
          content: 'Switch transcription to whisper-large-v3-turbo and lower VAD silence delay.',
          timestamp: now,
        },
      ],
      createdAt: now,
      updatedAt: now,
      model: 'llama-3.3-70b-versatile',
    },
  ];

  const pastSnippets = retrieveRelevantPastChatContext(
    convs,
    'conv_active',
    'voice mode tuning ke bare me batao'
  );
  assert.equal(pastSnippets.length, 1);
  assert.match(pastSnippets[0], /Xenosh Voice Mode Tuning/);
  assert.match(pastSnippets[0], /Outcome: Switch transcription to whisper-large-v3-turbo/);
  assert.ok(!pastSnippets.some((s) => s.includes('Locked Xenosh Secrets')));
});

test('Upgraded conversation summarizer and project risk detector extract constraints, files, stale/velocity risks, and severity-ranked next steps', () => {
  const longMessages = [
    { role: 'user' as const, content: 'Hi' }, // filler greeting should be ignored
    { role: 'user' as const, content: 'Always reply in short Hinglish and check server.ts and firestore.rules' },
    { role: 'assistant' as const, content: '## Security Audit\nVerified server.ts logs and firestore.rules ownership gates.' },
    { role: 'user' as const, content: 'Also optimize MainActivity.kt for Android battery life' },
    { role: 'assistant' as const, content: 'Paused WebView timers in onPause when voice mode is inactive.' },
    { role: 'user' as const, content: 'Recent message 1' },
    { role: 'assistant' as const, content: 'Recent answer 1' },
  ];

  const { summary, recentMessages } = summarizeOlderConversationMessages(longMessages, 2);
  assert.equal(recentMessages.length, 2);
  assert.ok(summary !== null);
  assert.match(summary!, /server\.ts/);
  assert.match(summary!, /firestore\.rules/);
  assert.match(summary!, /MainActivity\.kt/);
  assert.match(summary!, /preferences & constraints/i);
  assert.ok(!summary!.includes('User topics & goals: Hi'));

  const nowMs = new Date('2026-12-15T12:00:00Z').getTime();
  const staleRiskyProject: ProjectItem = {
    id: 'proj_stale',
    name: 'Mobile Release',
    description: 'Launch v2 APK',
    status: 'active',
    deadline: '2026-12-18', // 3 days away
    tasks: [
      { id: 't1', title: 'Fix WebView crash', status: 'todo', priority: 'high' }, // unscheduled high priority
      { id: 't2', title: 'Run APK smoke test', status: 'todo', priority: 'high' },
      { id: 't3', title: 'Write release notes', status: 'todo', priority: 'medium' },
      { id: 't4', title: 'Update icons', status: 'todo', priority: 'low' },
      { id: 't5', title: 'Verify deep links', status: 'todo', priority: 'medium' },
      { id: 't6', title: 'Check offline cache', status: 'todo', priority: 'low' },
    ],
    milestones: [],
    notes: '',
    createdAt: nowMs - 25 * 24 * 60 * 60 * 1000,
    updatedAt: nowMs - 18 * 24 * 60 * 60 * 1000, // 18 days stale
  };

  const health = computeProjectHealth(staleRiskyProject, nowMs);
  assert.ok(health.risks.some((r) => /Stale project/i.test(r)));
  assert.ok(health.risks.some((r) => /high-priority/i.test(r)));
  assert.ok(health.recommendations.length >= 2);
  assert.ok(health.score < 70);

  const healthyProject: ProjectItem = {
    id: 'proj_ok',
    name: 'Study Notes',
    description: 'Daily notes',
    status: 'active',
    tasks: [{ id: 'ok1', title: 'Review physics', status: 'in_progress', priority: 'medium' }],
    milestones: [],
    notes: '',
    createdAt: nowMs - 86400000,
    updatedAt: nowMs,
  };

  const insights = generateProactiveInsights([healthyProject, staleRiskyProject], [], nowMs);
  assert.ok(insights.length >= 2);
  // Higher severity insight must always be ranked first
  assert.equal(insights[0].projectId, 'proj_stale');
});
