import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  verifyFirebaseBearerToken,
  authorizeProviderConfigRequest,
  type KeyProvider,
} from './firebaseTokenVerifier.ts';

const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});

const TEST_PROJECT_ID = 'gifted-gasket-r7cdj';
const TEST_KID = 'test-key-2026';
const NOW = 1_800_000_000;

const testKeyProvider: KeyProvider = async () => ({
  [TEST_KID]: publicKey,
});

function signTestJwt(
  payload: Record<string, unknown>,
  headerOverrides: Record<string, unknown> = {},
  signingPrivateKey: string = privateKey
): string {
  const header = { alg: 'RS256', typ: 'JWT', kid: TEST_KID, ...headerOverrides };
  const headerB64 = Buffer.from(JSON.stringify(header)).toString('base64url');
  const payloadB64 = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(`${headerB64}.${payloadB64}`);
  signer.end();
  const signatureB64 = signer.sign(signingPrivateKey).toString('base64url');
  return `${headerB64}.${payloadB64}.${signatureB64}`;
}

function validPayload(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    aud: TEST_PROJECT_ID,
    iss: `https://securetoken.google.com/${TEST_PROJECT_ID}`,
    sub: 'uid_jagjit_verified_123',
    user_id: 'uid_jagjit_verified_123',
    email: 'jagjit@example.com',
    iat: NOW - 10,
    auth_time: NOW - 10,
    exp: NOW + 3600,
    ...overrides,
  };
}

test('verifyFirebaseBearerToken accepts cryptographically valid RS256 Firebase token', async () => {
  const token = signTestJwt(validPayload());
  const result = await verifyFirebaseBearerToken(`Bearer ${token}`, {
    expectedProjectId: TEST_PROJECT_ID,
    nowSeconds: NOW,
    keyProvider: testKeyProvider,
  });

  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.identity.uid, 'uid_jagjit_verified_123');
    assert.equal(result.identity.email, 'jagjit@example.com');
  }
});

test('verifyFirebaseBearerToken rejects forged signature and tampered payload', async () => {
  const validToken = signTestJwt(validPayload());
  const [headerB64, , sigB64] = validToken.split('.');
  const tamperedPayloadB64 = Buffer.from(
    JSON.stringify(validPayload({ sub: 'uid_admin_spoof', user_id: 'uid_admin_spoof' }))
  ).toString('base64url');

  const tamperedRes = await verifyFirebaseBearerToken(`Bearer ${headerB64}.${tamperedPayloadB64}.${sigB64}`, {
    expectedProjectId: TEST_PROJECT_ID,
    nowSeconds: NOW,
    keyProvider: testKeyProvider,
  });
  assert.equal(tamperedRes.ok, false);

  const fakeSigRes = await verifyFirebaseBearerToken('Bearer aaa.bbb.ccc', {
    expectedProjectId: TEST_PROJECT_ID,
    nowSeconds: NOW,
    keyProvider: testKeyProvider,
  });
  assert.equal(fakeSigRes.ok, false);
});

test('verifyFirebaseBearerToken rejects algorithm downgrade, wrong project, and expired token', async () => {
  const algNoneToken = signTestJwt(validPayload(), { alg: 'none' });
  const algNoneRes = await verifyFirebaseBearerToken(`Bearer ${algNoneToken}`, {
    expectedProjectId: TEST_PROJECT_ID,
    nowSeconds: NOW,
    keyProvider: testKeyProvider,
  });
  assert.equal(algNoneRes.ok, false);

  const wrongAudToken = signTestJwt(validPayload({ aud: 'other-project' }));
  const wrongAudRes = await verifyFirebaseBearerToken(`Bearer ${wrongAudToken}`, {
    expectedProjectId: TEST_PROJECT_ID,
    nowSeconds: NOW,
    keyProvider: testKeyProvider,
  });
  assert.equal(wrongAudRes.ok, false);

  const expiredToken = signTestJwt(validPayload({ exp: NOW - 120 }));
  const expiredRes = await verifyFirebaseBearerToken(`Bearer ${expiredToken}`, {
    expectedProjectId: TEST_PROJECT_ID,
    nowSeconds: NOW,
    keyProvider: testKeyProvider,
  });
  assert.equal(expiredRes.ok, false);
});

test('authorizeProviderConfigRequest blocks unauthenticated appassets.androidplatform.net and forged Bearer tokens', async () => {
  // Unauthenticated request from Android WebView origin MUST be rejected
  const unauthApk = await authorizeProviderConfigRequest(
    {
      headers: {
        host: 'nova-backend.run.app',
        origin: 'https://appassets.androidplatform.net',
      },
    },
    { expectedProjectId: TEST_PROJECT_ID, nowSeconds: NOW, keyProvider: testKeyProvider }
  );
  assert.equal(unauthApk.allowed, false);
  if (!unauthApk.allowed) {
    assert.equal(unauthApk.status, 401);
  }

  // Forged Bearer token from Android WebView origin MUST be rejected with 401
  const fakeBearerApk = await authorizeProviderConfigRequest(
    {
      headers: {
        host: 'nova-backend.run.app',
        origin: 'https://appassets.androidplatform.net',
        authorization: 'Bearer fake.forged.signature',
      },
    },
    { expectedProjectId: TEST_PROJECT_ID, nowSeconds: NOW, keyProvider: testKeyProvider }
  );
  assert.equal(fakeBearerApk.allowed, false);
  if (!fakeBearerApk.allowed) {
    assert.equal(fakeBearerApk.status, 401);
  }

  // Cryptographically verified Firebase Bearer token from Android WebView origin IS allowed
  const realToken = signTestJwt(validPayload());
  const verifiedApk = await authorizeProviderConfigRequest(
    {
      headers: {
        host: 'nova-backend.run.app',
        origin: 'https://appassets.androidplatform.net',
        authorization: `Bearer ${realToken}`,
      },
    },
    { expectedProjectId: TEST_PROJECT_ID, nowSeconds: NOW, keyProvider: testKeyProvider }
  );
  assert.equal(verifiedApk.allowed, true);
  if (verifiedApk.allowed) {
    assert.equal(verifiedApk.identity?.uid, 'uid_jagjit_verified_123');
  }

  // Strict same-origin web request without Bearer token IS allowed
  const sameOriginWeb = await authorizeProviderConfigRequest(
    {
      headers: {
        host: 'nova-backend.run.app',
        origin: 'https://nova-backend.run.app',
      },
    },
    { expectedProjectId: TEST_PROJECT_ID, nowSeconds: NOW, keyProvider: testKeyProvider }
  );
  assert.equal(sameOriginWeb.allowed, true);
});
