import test from 'node:test';
import assert from 'node:assert/strict';
import {
  collectProviderApiKeys,
  selectAccountKeyOrder,
  parseFirebaseBearerIdentity,
  checkAndRecordAccountUsage,
  getAccountUsageSnapshot,
  resetAccountUsageForTests,
} from './apiPool.ts';

function makeFakeJwt(payload: Record<string, any>): string {
  const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${header}.${body}.signature_segment`;
}

test('collectProviderApiKeys merges single key, comma pool, and numbered env vars uniquely', () => {
  const keys = collectProviderApiKeys('GROQ_API_KEY', 'GROQ_API_KEYS', {
    GROQ_API_KEY: 'gsk_primary_11111',
    GROQ_API_KEYS: 'gsk_primary_11111, gsk_second_22222, gsk_third_33333',
    GROQ_API_KEY_1: 'gsk_fourth_44444',
  });
  assert.deepEqual(keys, [
    'gsk_primary_11111',
    'gsk_second_22222',
    'gsk_third_33333',
    'gsk_fourth_44444',
  ]);
});

test('selectAccountKeyOrder assigns deterministic per-user slot and preserves all failover keys', () => {
  const pool = ['key_a', 'key_b', 'key_c'];
  const order1 = selectAccountKeyOrder(pool, 'user:alice_123');
  const order2 = selectAccountKeyOrder(pool, 'user:alice_123');
  assert.deepEqual(order1, order2);
  assert.equal(order1.length, 3);
  assert.deepEqual([...order1].sort(), [...pool].sort());
});

test('parseFirebaseBearerIdentity validates audience, issuer, and expiry', () => {
  const now = 1_800_000_000;
  const validToken = makeFakeJwt({
    user_id: 'uid_jagjit_01',
    email: 'jagjit@example.com',
    aud: 'proj-nova',
    iss: 'https://securetoken.google.com/proj-nova',
    exp: now + 3600,
  });

  const parsed = parseFirebaseBearerIdentity(`Bearer ${validToken}`, 'proj-nova', now);
  assert.deepEqual(parsed, { uid: 'uid_jagjit_01', email: 'jagjit@example.com' });

  // Wrong project audience is rejected
  assert.equal(parseFirebaseBearerIdentity(`Bearer ${validToken}`, 'other-proj', now), null);

  // Expired token is rejected
  assert.equal(parseFirebaseBearerIdentity(`Bearer ${validToken}`, 'proj-nova', now + 5000), null);
});

test('per-account usage buckets isolate User A from User B completely', () => {
  resetAccountUsageForTests();
  const now = Date.now();
  const userA = { accountId: 'user:alice', uid: 'alice', email: 'a@test.com', isAuthenticated: true };
  const userB = { accountId: 'user:bob', uid: 'bob', email: 'b@test.com', isAuthenticated: true };

  // Exhaust User A minute limit (30)
  for (let i = 0; i < 30; i++) {
    assert.equal(checkAndRecordAccountUsage(userA, now).allowed, true);
  }
  assert.equal(checkAndRecordAccountUsage(userA, now).allowed, false);

  // User B is completely unaffected
  assert.equal(checkAndRecordAccountUsage(userB, now).allowed, true);

  const snapB = getAccountUsageSnapshot(userB, { GROQ_API_KEY: 'gsk_valid_key_12345' }, now);
  assert.equal(snapB.requestsToday, 1);
  assert.equal(snapB.authenticated, true);
  assert.equal(snapB.activeEngine, 'groq');
});
