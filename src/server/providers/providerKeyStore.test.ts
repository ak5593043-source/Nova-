import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  isConfigurableProviderId,
  validateApiKeyInput,
  maskApiKey,
  setUserProviderKey,
  getUserProviderKey,
  getUserProviderKeyMeta,
  removeUserProviderKey,
  scrubSecretsFromText,
  PROVIDER_DOCS_URLS,
} from './providerKeyStore.ts';

describe('Server-side encrypted providerKeyStore', () => {
  it('validates configurable provider IDs strictly', () => {
    assert.equal(isConfigurableProviderId('groq'), true);
    assert.equal(isConfigurableProviderId('gemini'), true);
    assert.equal(isConfigurableProviderId('mistral'), true);
    assert.equal(isConfigurableProviderId('nvidia'), false);
    assert.equal(isConfigurableProviderId('openrouter'), false);
    assert.equal(isConfigurableProviderId('pollinations'), false);
    assert.equal(isConfigurableProviderId('../etc/passwd'), false);
    assert.equal(isConfigurableProviderId(''), false);
  });

  it('rejects malformed, empty, or whitespace-containing API keys', () => {
    assert.equal(validateApiKeyInput('').ok, false);
    assert.equal(validateApiKeyInput('short').ok, false);
    assert.equal(validateApiKeyInput('gsk_has space inside 12345').ok, false);
    assert.equal(validateApiKeyInput('mistral-\nnewline123456').ok, false);

    const valid = validateApiKeyInput('  gsk_testkey1234567890  ');
    assert.equal(valid.ok, true);
    if (valid.ok) {
      assert.equal(valid.key, 'gsk_testkey1234567890');
    }
  });

  it('encrypts, retrieves, masks, isolates per account, and removes keys cleanly', () => {
    const acctA = 'test-account-alpha';
    const acctB = 'test-account-beta';
    const secretA = 'mistral-alphaSecretKey987654';
    const secretB = 'mistral-betaSecretKey112233';

    try {
      const metaA = setUserProviderKey('mistral', secretA, acctA);
      setUserProviderKey('mistral', secretB, acctB);

      // Masked preview never leaks the full secret
      assert.equal(metaA.maskedKey, '••••7654');
      assert.equal(metaA.maskedKey.includes('alphaSecret'), false);
      assert.equal(maskApiKey(secretA), '••••7654');

      // Per-account isolation
      assert.equal(getUserProviderKey('mistral', acctA), secretA);
      assert.equal(getUserProviderKey('mistral', acctB), secretB);
      assert.equal(getUserProviderKey('mistral', 'unknown-account'), null);

      const metaCheck = getUserProviderKeyMeta('mistral', acctA);
      assert.equal(metaCheck.hasUserKey, true);
      assert.equal(metaCheck.maskedKey, '••••7654');

      // Removal only deletes that account's key
      assert.equal(removeUserProviderKey('mistral', acctA), true);
      assert.equal(getUserProviderKey('mistral', acctA), null);
      assert.equal(getUserProviderKey('mistral', acctB), secretB);
      assert.equal(removeUserProviderKey('mistral', acctA), false);
    } finally {
      removeUserProviderKey('mistral', acctA);
      removeUserProviderKey('mistral', acctB);
    }
  });

  it('scrubs secret key patterns from error text before returning to UI or logs', () => {
    const raw =
      'Auth failed for gsk_SuperSecretGroqKey12345678, sk-or-v1-OpenRouterSecret99887766, AIzaSyFakeGeminiSecret123456789012345, nvapi-SecretNvidiaKey9876543210';
    const cleaned = scrubSecretsFromText(raw);
    assert.equal(cleaned.includes('SuperSecretGroqKey'), false);
    assert.equal(cleaned.includes('OpenRouterSecret'), false);
    assert.equal(cleaned.includes('FakeGeminiSecret'), false);
    assert.equal(cleaned.includes('SecretNvidiaKey'), false);
    assert.ok(cleaned.includes('[REDACTED_KEY]'));
  });

  it('exposes official HTTPS provider key console URLs', () => {
    assert.equal(PROVIDER_DOCS_URLS.groq, 'https://console.groq.com/keys');
    assert.equal(PROVIDER_DOCS_URLS.openrouter, 'https://openrouter.ai/settings/keys');
    assert.equal(PROVIDER_DOCS_URLS.gemini, 'https://aistudio.google.com/apikey');
    assert.equal(PROVIDER_DOCS_URLS.nvidia, 'https://build.nvidia.com/');
  });
});
