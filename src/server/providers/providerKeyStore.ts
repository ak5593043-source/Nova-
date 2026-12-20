import crypto from 'crypto';
import type { ProviderId } from './types.ts';

export type ConfigurableProviderId = 'groq' | 'gemini' | 'mistral' | 'elevenlabs';

export const CONFIGURABLE_PROVIDER_IDS: readonly ConfigurableProviderId[] = [
  'groq',
  'gemini',
  'mistral',
  'elevenlabs',
] as const;

export const ELEVENLABS_DOCS_URL = 'https://elevenlabs.io/app/settings/api-keys';

export const PROVIDER_DOCS_URLS: Record<ProviderId, string> = {
  groq: 'https://console.groq.com/keys',
  openrouter: 'https://openrouter.ai/settings/keys',
  gemini: 'https://aistudio.google.com/apikey',
  nvidia: 'https://build.nvidia.com/',
  mistral: 'https://console.mistral.ai/api-keys',
  pollinations: 'https://enter.pollinations.ai',
  sambanova: 'https://cloud.sambanova.ai',
};

interface EncryptedKeyRecord {
  ciphertext: Buffer;
  iv: Buffer;
  authTag: Buffer;
  maskedKey: string;
  updatedAt: number;
}

export interface StoredKeyMeta {
  hasUserKey: boolean;
  maskedKey: string | null;
  updatedAt: number | null;
}

// Ephemeral 256-bit runtime encryption key (or derived from server-only vault secret if set).
// Keys remain encrypted in memory and are never persisted in plaintext or sent back to the client.
const VAULT_ENCRYPTION_KEY: Buffer = (() => {
  const envSecret = process.env.NOVA_KEY_VAULT_SECRET?.trim();
  if (envSecret && envSecret.length >= 16) {
    return crypto.createHash('sha256').update(envSecret, 'utf8').digest();
  }
  return crypto.randomBytes(32);
})();

// Map<accountId, Map<ConfigurableProviderId, EncryptedKeyRecord>>
const encryptedKeyVault = new Map<string, Map<ConfigurableProviderId, EncryptedKeyRecord>>();

const VALID_API_KEY_RE = /^[\x21-\x7E]{10,300}$/;

function normalizeAccountScope(accountId?: string | null): string {
  const cleaned = String(accountId || 'default').trim().slice(0, 140);
  return cleaned || 'default';
}

export function isConfigurableProviderId(value: string): value is ConfigurableProviderId {
  return (CONFIGURABLE_PROVIDER_IDS as readonly string[]).includes(value);
}

export function validateApiKeyInput(raw: unknown): { ok: true; key: string } | { ok: false; error: string } {
  if (typeof raw !== 'string') {
    return { ok: false, error: 'API key must be a valid string.' };
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: false, error: 'Please enter an API key.' };
  }
  if (trimmed.length < 10 || trimmed.length > 300) {
    return { ok: false, error: 'API key length looks invalid (expected 10–300 characters).' };
  }
  if (!VALID_API_KEY_RE.test(trimmed)) {
    return { ok: false, error: 'API key contains invalid whitespace or control characters.' };
  }
  return { ok: true, key: trimmed };
}

export function maskApiKey(apiKey: string): string {
  const trimmed = apiKey.trim();
  if (trimmed.length >= 12) {
    return `••••${trimmed.slice(-4)}`;
  }
  return '••••••••';
}

function encryptSecret(plaintext: string): Omit<EncryptedKeyRecord, 'maskedKey' | 'updatedAt'> {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', VAULT_ENCRYPTION_KEY, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return { ciphertext, iv, authTag };
}

function decryptSecret(record: EncryptedKeyRecord): string | null {
  try {
    const decipher = crypto.createDecipheriv('aes-256-gcm', VAULT_ENCRYPTION_KEY, record.iv);
    decipher.setAuthTag(record.authTag);
    const decrypted = Buffer.concat([decipher.update(record.ciphertext), decipher.final()]);
    return decrypted.toString('utf8');
  } catch {
    return null;
  }
}

export function setUserProviderKey(
  providerId: ConfigurableProviderId,
  rawApiKey: string,
  accountId?: string | null
): { maskedKey: string; updatedAt: number } {
  const check = validateApiKeyInput(rawApiKey);
  if (!check.ok) {
    throw new Error(check.error);
  }

  const scope = normalizeAccountScope(accountId);
  let accountMap = encryptedKeyVault.get(scope);
  if (!accountMap) {
    accountMap = new Map();
    encryptedKeyVault.set(scope, accountMap);
  }

  const { ciphertext, iv, authTag } = encryptSecret(check.key);
  const maskedKey = maskApiKey(check.key);
  const updatedAt = Date.now();

  accountMap.set(providerId, {
    ciphertext,
    iv,
    authTag,
    maskedKey,
    updatedAt,
  });

  return { maskedKey, updatedAt };
}

export function getUserProviderKey(
  providerId: ProviderId | ConfigurableProviderId,
  accountId?: string | null
): string | null {
  if (!isConfigurableProviderId(providerId)) return null;
  const scope = normalizeAccountScope(accountId);
  const record = encryptedKeyVault.get(scope)?.get(providerId);
  if (!record) return null;
  return decryptSecret(record);
}

export function removeUserProviderKey(
  providerId: ConfigurableProviderId,
  accountId?: string | null
): boolean {
  const scope = normalizeAccountScope(accountId);
  const accountMap = encryptedKeyVault.get(scope);
  if (!accountMap) return false;
  const deleted = accountMap.delete(providerId);
  if (accountMap.size === 0) {
    encryptedKeyVault.delete(scope);
  }
  return deleted;
}

export function getUserProviderKeyMeta(
  providerId: ProviderId | ConfigurableProviderId,
  accountId?: string | null
): StoredKeyMeta {
  if (!isConfigurableProviderId(providerId)) {
    return { hasUserKey: false, maskedKey: null, updatedAt: null };
  }
  const scope = normalizeAccountScope(accountId);
  const record = encryptedKeyVault.get(scope)?.get(providerId);
  if (!record) {
    return { hasUserKey: false, maskedKey: null, updatedAt: null };
  }
  return {
    hasUserKey: true,
    maskedKey: record.maskedKey,
    updatedAt: record.updatedAt,
  };
}

/**
 * Redacts any stored API keys or common provider key prefixes from error text before logging or returning to UI.
 */
export function scrubSecretsFromText(text: string, accountId?: string | null): string {
  let clean = String(text || '');
  if (!clean) return clean;

  // Scrub common provider token shapes (including ElevenLabs sk_ / xi_ keys)
  clean = clean.replace(
    /\b(gsk_[A-Za-z0-9_-]{12,}|sk-or-v1-[A-Za-z0-9_-]{12,}|sk[-_][A-Za-z0-9_-]{16,}|xi[-_][A-Za-z0-9_-]{16,}|AIza[A-Za-z0-9_-]{20,}|nvapi-[A-Za-z0-9_-]{12,})\b/g,
    '[REDACTED_KEY]'
  );

  // Also scrub any decrypted key stored for this account
  const scope = normalizeAccountScope(accountId);
  const accountMap = encryptedKeyVault.get(scope);
  if (accountMap) {
    for (const record of accountMap.values()) {
      const secret = decryptSecret(record);
      if (secret && secret.length >= 10 && clean.includes(secret)) {
        clean = clean.split(secret).join('[REDACTED_KEY]');
      }
    }
  }

  return clean;
}

export function clearUserProviderKeysForTests(): void {
  encryptedKeyVault.clear();
}
