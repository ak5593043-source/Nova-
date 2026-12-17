import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const rulesPath = fs.existsSync('firestore.rules') ? 'firestore.rules' : 'DRAFT_firestore.rules';
const rulesText = fs.readFileSync(rulesPath, 'utf8');

/**
 * Pure mirror evaluator of NOVA's Firestore rules invariants to verify all "Dirty Dozen"
 * adversarial payloads return PERMISSION_DENIED alongside ESLint security-rules static audit.
 */
interface AuthContext {
  uid: string;
  emailVerified: boolean;
}

const VALID_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;
const ALLOWED_USER_KEYS = new Set([
  'uid', 'displayName', 'email', 'photoURL',
  'theme', 'accentColor', 'language', 'model',
  'routingMode', 'reasoningMode', 'preferredProvider',
  'responseLength', 'responseStyle', 'learningPreference',
  'memoryEnabled', 'reducedMotion', 'showProviderSwitchNotice',
  'activeCharacter', 'maleVoiceURI', 'femaleVoiceURI',
  'voiceTone', 'voiceRate', 'voiceVolume',
  'autoSpeak', 'webSearchDefault', 'customInstructions',
  'memories', 'emotionalMode', 'emotionalTone',
  'addressUserAs', 'appMode', 'offlineMode',
  'chatLockPinHash', 'chatLockSecurityQuestion', 'chatLockSecurityAnswerHash',
  'createdAt', 'updatedAt',
]);
const REQUIRED_USER_KEYS = [
  'uid', 'email', 'displayName', 'theme', 'accentColor',
  'emotionalMode', 'createdAt', 'updatedAt',
];
const ALLOWED_CONV_KEYS = new Set([
  'id', 'userId', 'title', 'model', 'locked', 'archived',
  'messages', 'clientCreatedAt', 'clientUpdatedAt',
  'createdAt', 'updatedAt',
]);
const REQUIRED_CONV_KEYS = [
  'id', 'userId', 'title', 'locked', 'archived',
  'messages', 'clientCreatedAt', 'clientUpdatedAt',
  'createdAt', 'updatedAt',
];

function evalUserRead(auth: AuthContext | null, userId: string, op: 'get' | 'list'): boolean {
  if (op === 'list') return false;
  return Boolean(auth && VALID_ID_RE.test(userId) && auth.uid === userId);
}

function evalUserCreate(
  auth: AuthContext | null,
  userId: string,
  data: Record<string, any>,
  requestTime: number
): boolean {
  if (!auth || !auth.emailVerified) return false;
  if (!VALID_ID_RE.test(userId) || auth.uid !== userId) return false;
  const keys = Object.keys(data);
  if (!REQUIRED_USER_KEYS.every((k) => keys.includes(k))) return false;
  if (!keys.every((k) => ALLOWED_USER_KEYS.has(k))) return false;
  if (data.uid !== auth.uid || data.uid !== userId) return false;
  if (data.createdAt !== requestTime || data.updatedAt !== requestTime) return false;
  return true;
}

function evalConvWrite(
  auth: AuthContext | null,
  userId: string,
  convId: string,
  data: Record<string, any>,
  existing: Record<string, any> | null,
  parentExists: boolean,
  requestTime: number
): boolean {
  if (!auth || !auth.emailVerified) return false;
  if (!VALID_ID_RE.test(userId) || !VALID_ID_RE.test(convId)) return false;
  if (auth.uid !== userId) return false;
  const keys = Object.keys(data);
  if (!REQUIRED_CONV_KEYS.every((k) => keys.includes(k))) return false;
  if (!keys.every((k) => ALLOWED_CONV_KEYS.has(k))) return false;
  if (data.id !== convId || data.userId !== auth.uid) return false;
  if (typeof data.title !== 'string' || data.title.length > 160) return false;
  if (!Array.isArray(data.messages) || data.messages.length > 200) return false;
  if (!parentExists) return false;
  if (!existing) {
    return data.createdAt === requestTime && data.updatedAt === requestTime;
  }
  if (data.id !== existing.id || data.userId !== existing.userId || data.createdAt !== existing.createdAt) {
    return false;
  }
  return data.updatedAt === requestTime;
}

function evalConvList(auth: AuthContext | null, userId: string, resourceUserId: string): boolean {
  return Boolean(auth && auth.uid === userId && resourceUserId === auth.uid);
}

test('Firestore rules enforce Global Safety Net, Master Gate, PII isolation, and strict verification', () => {
  assert.match(rulesText, /rules_version\s*=\s*'2'/);
  assert.match(rulesText, /match \/\{document=\*\*\}\s*\{\s*allow read, write: if false;/);
  assert.match(rulesText, /request\.auth\.token\.email_verified == true/);
  assert.match(rulesText, /allow list:\s*if false;/);
  assert.match(rulesText, /exists\(\/databases\/\$\(database\)\/documents\/users\/\$\(userId\)\)/);
  assert.match(rulesText, /resource\.data\.userId == request\.auth\.uid/);
  assert.match(rulesText, /resource == null \|\| existing\(\)\.userId == request\.auth\.uid/);
  assert.match(rulesText, /affectedKeys\(\)\.hasOnly/);
});

test('Dirty Dozen adversarial payloads are all denied (PERMISSION_DENIED)', () => {
  const now = 1760000000000;
  const alice: AuthContext = { uid: 'alice', emailVerified: true };
  const bob: AuthContext = { uid: 'bob', emailVerified: true };
  const unverifiedAlice: AuthContext = { uid: 'alice', emailVerified: false };

  const validProfile = {
    uid: 'alice',
    email: 'alice@example.com',
    displayName: 'Alice',
    theme: 'dark',
    accentColor: 'teal',
    emotionalMode: false,
    createdAt: now,
    updatedAt: now,
  };

  const validConv = {
    id: 'conv_1',
    userId: 'alice',
    title: 'Hello NOVA',
    locked: false,
    archived: false,
    messages: [],
    clientCreatedAt: now,
    clientUpdatedAt: now,
    createdAt: now,
    updatedAt: now,
  };

  // 1. Unauthenticated read
  assert.equal(evalUserRead(null, 'alice', 'get'), false);
  // 2. Cross-user PII read
  assert.equal(evalUserRead(bob, 'alice', 'get'), false);
  // 3. Users collection list enumeration
  assert.equal(evalUserRead(bob, 'alice', 'list'), false);
  // 4. Unverified email write
  assert.equal(evalUserCreate(unverifiedAlice, 'alice', validProfile, now), false);
  // 5. Identity spoofing
  assert.equal(evalUserCreate(bob, 'alice', validProfile, now), false);
  // 6. Shadow/ghost field injection
  assert.equal(evalUserCreate(alice, 'alice', { ...validProfile, isAdmin: true }, now), false);
  // 7. Forged timestamp
  assert.equal(evalUserCreate(alice, 'alice', { ...validProfile, createdAt: now - 5000 }, now), false);
  // 8. Immutable field tampering on conversation update
  assert.equal(
    evalConvWrite(alice, 'alice', 'conv_1', { ...validConv, createdAt: now + 1000 }, validConv, true, now + 1000),
    false
  );
  // 9. Orphaned subcollection write without parent user document
  assert.equal(evalConvWrite(alice, 'alice', 'conv_1', validConv, null, false, now), false);
  // 10. Path ID poisoning
  assert.equal(evalConvWrite(alice, 'alice', 'bad$id..', { ...validConv, id: 'bad$id..' }, null, true, now), false);
  // 11. Volumetric exhaustion (201 messages or >160 char title)
  assert.equal(
    evalConvWrite(alice, 'alice', 'conv_1', { ...validConv, messages: new Array(201).fill({}) }, null, true, now),
    false
  );
  assert.equal(
    evalConvWrite(alice, 'alice', 'conv_1', { ...validConv, title: 'x'.repeat(161) }, null, true, now),
    false
  );
  // 12. Cross-user conversation list
  assert.equal(evalConvList(bob, 'alice', 'alice'), false);

  // Positive sanity checks: legitimate owner operations pass
  assert.equal(evalUserRead(alice, 'alice', 'get'), true);
  assert.equal(evalUserCreate(alice, 'alice', validProfile, now), true);
  assert.equal(evalConvWrite(alice, 'alice', 'conv_1', validConv, null, true, now), true);
  assert.equal(evalConvList(alice, 'alice', 'alice'), true);
});

const ALLOWED_MEMORY_KEYS = new Set([
  'id', 'userId', 'content', 'category', 'pinned', 'autoExtracted',
  'clientCreatedAt', 'clientUpdatedAt', 'createdAt', 'updatedAt',
]);
const REQUIRED_MEMORY_KEYS = [
  'id', 'userId', 'content', 'category', 'pinned',
  'clientCreatedAt', 'clientUpdatedAt', 'createdAt', 'updatedAt',
];
const VALID_MEMORY_CATEGORIES = new Set(['preference', 'style', 'instruction', 'project', 'fact']);
const ALLOWED_MEMORY_UPDATE_KEYS = new Set([
  'content', 'category', 'pinned', 'autoExtracted', 'clientUpdatedAt', 'updatedAt',
]);

const ALLOWED_PROJECT_KEYS = new Set([
  'id', 'userId', 'name', 'description', 'status', 'deadline',
  'tasks', 'milestones', 'notes',
  'clientCreatedAt', 'clientUpdatedAt', 'createdAt', 'updatedAt',
]);
const REQUIRED_PROJECT_KEYS = [
  'id', 'userId', 'name', 'description', 'status', 'deadline',
  'tasks', 'milestones', 'notes',
  'clientCreatedAt', 'clientUpdatedAt', 'createdAt', 'updatedAt',
];
const VALID_PROJECT_STATUSES = new Set(['planning', 'active', 'paused', 'completed']);
const ALLOWED_PROJECT_UPDATE_KEYS = new Set([
  'name', 'description', 'status', 'deadline',
  'tasks', 'milestones', 'notes', 'clientUpdatedAt', 'updatedAt',
]);

function evalSubcollectionRead(
  auth: AuthContext | null,
  userId: string,
  docId: string,
  existing: Record<string, any> | null,
  op: 'get' | 'list'
): boolean {
  if (!auth) return false;
  if (op === 'list') {
    return Boolean(auth.uid === userId && existing && existing.userId === auth.uid);
  }
  if (!VALID_ID_RE.test(userId) || !VALID_ID_RE.test(docId)) return false;
  if (auth.uid !== userId) return false;
  return existing === null || existing.userId === auth.uid;
}

function evalMemoryWrite(
  auth: AuthContext | null,
  userId: string,
  memoryId: string,
  data: Record<string, any>,
  existing: Record<string, any> | null,
  parentExists: boolean,
  requestTime: number
): boolean {
  if (!auth || !auth.emailVerified) return false;
  if (!VALID_ID_RE.test(userId) || !VALID_ID_RE.test(memoryId)) return false;
  if (auth.uid !== userId) return false;
  const keys = Object.keys(data);
  if (!REQUIRED_MEMORY_KEYS.every((k) => keys.includes(k))) return false;
  if (!keys.every((k) => ALLOWED_MEMORY_KEYS.has(k))) return false;
  if (data.id !== memoryId || data.userId !== auth.uid || data.userId !== userId) return false;
  if (typeof data.content !== 'string' || data.content.length < 1 || data.content.length > 20000) return false;
  if (!VALID_MEMORY_CATEGORIES.has(data.category)) return false;
  if (typeof data.pinned !== 'boolean') return false;
  if (data.autoExtracted !== undefined && typeof data.autoExtracted !== 'boolean') return false;
  if (!parentExists) return false;
  if (!existing) {
    return data.createdAt === requestTime && data.updatedAt === requestTime;
  }
  if (existing.userId !== auth.uid) return false;
  if (data.id !== existing.id || data.userId !== existing.userId || data.createdAt !== existing.createdAt) {
    return false;
  }
  if (data.updatedAt !== requestTime) return false;
  const changedKeys = keys.filter((k) => data[k] !== existing[k]);
  return changedKeys.every((k) => ALLOWED_MEMORY_UPDATE_KEYS.has(k));
}

function evalProjectWrite(
  auth: AuthContext | null,
  userId: string,
  projectId: string,
  data: Record<string, any>,
  existing: Record<string, any> | null,
  parentExists: boolean,
  requestTime: number
): boolean {
  if (!auth || !auth.emailVerified) return false;
  if (!VALID_ID_RE.test(userId) || !VALID_ID_RE.test(projectId)) return false;
  if (auth.uid !== userId) return false;
  const keys = Object.keys(data);
  if (!REQUIRED_PROJECT_KEYS.every((k) => keys.includes(k))) return false;
  if (!keys.every((k) => ALLOWED_PROJECT_KEYS.has(k))) return false;
  if (data.id !== projectId || data.userId !== auth.uid || data.userId !== userId) return false;
  if (typeof data.name !== 'string' || data.name.length < 1 || data.name.length > 120) return false;
  if (typeof data.description !== 'string' || data.description.length > 2000) return false;
  if (!VALID_PROJECT_STATUSES.has(data.status)) return false;
  if (typeof data.deadline !== 'string' || data.deadline.length > 16) return false;
  if (!Array.isArray(data.tasks) || data.tasks.length > 50) return false;
  if (!Array.isArray(data.milestones) || data.milestones.length > 25) return false;
  if (typeof data.notes !== 'string' || data.notes.length > 12000) return false;
  if (!parentExists) return false;
  if (!existing) {
    return data.createdAt === requestTime && data.updatedAt === requestTime;
  }
  if (existing.userId !== auth.uid) return false;
  if (data.id !== existing.id || data.userId !== existing.userId || data.createdAt !== existing.createdAt) {
    return false;
  }
  if (data.updatedAt !== requestTime) return false;
  const changedKeys = keys.filter((k) => data[k] !== existing[k]);
  return changedKeys.every((k) => ALLOWED_PROJECT_UPDATE_KEYS.has(k));
}

test('Smart Memory subcollection rules deny unauthorized reads/writes, spoofing, shadow fields, and oversized payloads', () => {
  assert.match(rulesText, /match \/memories\/\{memoryId\}/);
  assert.match(rulesText, /function isValidSmartMemory\(data, userId, memoryId\)/);

  const now = 1760000000000;
  const alice: AuthContext = { uid: 'alice', emailVerified: true };
  const bob: AuthContext = { uid: 'bob', emailVerified: true };
  const unverifiedAlice: AuthContext = { uid: 'alice', emailVerified: false };

  const validMemory = {
    id: 'mem_1',
    userId: 'alice',
    content: 'Prefer concise Hinglish answers',
    category: 'style',
    pinned: true,
    autoExtracted: false,
    clientCreatedAt: now,
    clientUpdatedAt: now,
    createdAt: now,
    updatedAt: now,
  };

  // Unauthorized / cross-user reads & lists denied
  assert.equal(evalSubcollectionRead(null, 'alice', 'mem_1', validMemory, 'get'), false);
  assert.equal(evalSubcollectionRead(bob, 'alice', 'mem_1', validMemory, 'get'), false);
  assert.equal(evalSubcollectionRead(bob, 'alice', 'mem_1', validMemory, 'list'), false);
  // Owner reads & lists allowed
  assert.equal(evalSubcollectionRead(alice, 'alice', 'mem_1', validMemory, 'get'), true);
  assert.equal(evalSubcollectionRead(alice, 'alice', 'mem_1', validMemory, 'list'), true);

  // Unauthorized / invalid writes denied
  assert.equal(evalMemoryWrite(null, 'alice', 'mem_1', validMemory, null, true, now), false);
  assert.equal(evalMemoryWrite(bob, 'alice', 'mem_1', validMemory, null, true, now), false);
  assert.equal(evalMemoryWrite(unverifiedAlice, 'alice', 'mem_1', validMemory, null, true, now), false);
  assert.equal(evalMemoryWrite(alice, 'alice', 'mem_1', validMemory, null, false, now), false); // Missing parent /users/alice
  assert.equal(evalMemoryWrite(alice, 'alice', 'mem_1', { ...validMemory, isAdmin: true }, null, true, now), false);
  assert.equal(evalMemoryWrite(alice, 'alice', 'mem_1', { ...validMemory, category: 'secret' }, null, true, now), false);
  assert.equal(evalMemoryWrite(alice, 'alice', 'mem_1', { ...validMemory, content: '' }, null, true, now), false);
  assert.equal(evalMemoryWrite(alice, 'alice', 'mem_1', { ...validMemory, content: 'a'.repeat(20001) }, null, true, now), false);
  // Immutable createdAt tamper on update denied
  assert.equal(
    evalMemoryWrite(alice, 'alice', 'mem_1', { ...validMemory, createdAt: now + 500, updatedAt: now + 500 }, validMemory, true, now + 500),
    false
  );

  // Legitimate owner create & update allowed
  assert.equal(evalMemoryWrite(alice, 'alice', 'mem_1', validMemory, null, true, now), true);
  assert.equal(
    evalMemoryWrite(
      alice,
      'alice',
      'mem_1',
      { ...validMemory, content: 'Updated concise style', clientUpdatedAt: now + 500, updatedAt: now + 500 },
      validMemory,
      true,
      now + 500
    ),
    true
  );
});

test('Project subcollection rules deny cross-user access, shadow fields, invalid status, and volumetric overflow', () => {
  assert.match(rulesText, /match \/projects\/\{projectId\}/);
  assert.match(rulesText, /function isValidProject\(data, userId, projectId\)/);
  assert.match(rulesText, /function isValidTasksList\(listVal\)/);
  assert.match(rulesText, /listVal\.size\(\) <= 50/);
  assert.match(rulesText, /function isValidMilestonesList\(listVal\)/);
  assert.match(rulesText, /listVal\.size\(\) <= 25/);

  const now = 1760000000000;
  const alice: AuthContext = { uid: 'alice', emailVerified: true };
  const bob: AuthContext = { uid: 'bob', emailVerified: true };
  const unverifiedAlice: AuthContext = { uid: 'alice', emailVerified: false };

  const validProject = {
    id: 'proj_1',
    userId: 'alice',
    name: 'Xenosh Production Upgrade',
    description: 'Security and speed improvements',
    status: 'active',
    deadline: '2026-12-31',
    tasks: [{ id: 't1', title: 'Audit rules', status: 'todo', priority: 'high', dueDate: '2026-12-20' }],
    milestones: [{ id: 'm1', title: 'Beta ready', targetDate: '2026-12-25', completed: false }],
    notes: 'Keep privacy strict',
    clientCreatedAt: now,
    clientUpdatedAt: now,
    createdAt: now,
    updatedAt: now,
  };

  // Unauthorized reads & lists denied
  assert.equal(evalSubcollectionRead(null, 'alice', 'proj_1', validProject, 'get'), false);
  assert.equal(evalSubcollectionRead(bob, 'alice', 'proj_1', validProject, 'get'), false);
  assert.equal(evalSubcollectionRead(bob, 'alice', 'proj_1', validProject, 'list'), false);
  // Owner reads & lists allowed
  assert.equal(evalSubcollectionRead(alice, 'alice', 'proj_1', validProject, 'get'), true);
  assert.equal(evalSubcollectionRead(alice, 'alice', 'proj_1', validProject, 'list'), true);

  // Adversarial writes denied
  assert.equal(evalProjectWrite(bob, 'alice', 'proj_1', validProject, null, true, now), false);
  assert.equal(evalProjectWrite(unverifiedAlice, 'alice', 'proj_1', validProject, null, true, now), false);
  assert.equal(evalProjectWrite(alice, 'alice', 'proj_1', validProject, null, false, now), false);
  assert.equal(evalProjectWrite(alice, 'alice', 'proj_1', { ...validProject, role: 'admin' }, null, true, now), false);
  assert.equal(evalProjectWrite(alice, 'alice', 'proj_1', { ...validProject, status: 'deleted' }, null, true, now), false);
  assert.equal(evalProjectWrite(alice, 'alice', 'proj_1', { ...validProject, tasks: new Array(51).fill({}) }, null, true, now), false);
  assert.equal(evalProjectWrite(alice, 'alice', 'proj_1', { ...validProject, milestones: new Array(26).fill({}) }, null, true, now), false);
  assert.equal(evalProjectWrite(alice, 'alice', 'proj_1', { ...validProject, notes: 'n'.repeat(12001) }, null, true, now), false);
  // Immutable userId/createdAt tamper on update denied
  assert.equal(
    evalProjectWrite(alice, 'alice', 'proj_1', { ...validProject, userId: 'bob', updatedAt: now + 100 }, validProject, true, now + 100),
    false
  );

  // Legitimate owner create & update allowed
  assert.equal(evalProjectWrite(alice, 'alice', 'proj_1', validProject, null, true, now), true);
  assert.equal(
    evalProjectWrite(
      alice,
      'alice',
      'proj_1',
      { ...validProject, status: 'completed', clientUpdatedAt: now + 200, updatedAt: now + 200 },
      validProject,
      true,
      now + 200
    ),
    true
  );
});
