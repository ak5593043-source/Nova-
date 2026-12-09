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
