import fs from 'fs';
import path from 'path';
import type { Request } from 'express';
import {
  verifyFirebaseBearerToken,
  type VerifyTokenOptions,
} from './firebaseTokenVerifier.ts';

export interface ResolvedAccount {
  accountId: string;
  uid: string | null;
  email: string | null;
  isAuthenticated: boolean;
}

export interface AccountUsageSnapshot {
  accountId: string;
  authenticated: boolean;
  email: string | null;
  requestsToday: number;
  dailyLimit: number;
  minuteRemaining: number;
  minuteLimit: number;
  groqKeyPoolSize: number;
  geminiKeyPoolSize: number;
  assignedSlot: number;
  activeEngine: 'groq' | 'gemini' | 'none';
}

interface AccountBucket {
  dayKey: string;
  requestsToday: number;
  minuteTimestamps: number[];
}

const AUTH_DAILY_LIMIT = 400;
const GUEST_DAILY_LIMIT = 80;
const AUTH_MINUTE_LIMIT = 30;
const GUEST_MINUTE_LIMIT = 12;

const accountBuckets = new Map<string, AccountBucket>();

let cachedFirebaseProjectId: string | null | undefined;
function getFirebaseProjectId(): string | null {
  if (cachedFirebaseProjectId !== undefined) return cachedFirebaseProjectId;
  try {
    const cfgPath = path.join(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(cfgPath)) {
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
      if (parsed && typeof parsed.projectId === 'string' && parsed.projectId.trim()) {
        const projectId = parsed.projectId.trim();
        cachedFirebaseProjectId = projectId;
        return projectId;
      }
    }
  } catch {
    // Ignore config read errors
  }
  cachedFirebaseProjectId = null;
  return null;
}

function decodeBase64UrlJson(segment: string): Record<string, any> | null {
  try {
    const padded = segment.replace(/-/g, '+').replace(/_/g, '/');
    const padLen = (4 - (padded.length % 4)) % 4;
    const raw = Buffer.from(padded + '='.repeat(padLen), 'base64').toString('utf8');
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * Parses JWT claims from an Authorization Bearer ID token (structural check only).
 * For security-sensitive server routes, always use `resolveRequestAccountVerified`.
 */
export function parseFirebaseBearerIdentity(
  authHeader: string | undefined,
  expectedProjectId: string | null = getFirebaseProjectId(),
  nowSeconds = Math.floor(Date.now() / 1000)
): { uid: string; email: string | null } | null {
  if (!authHeader || typeof authHeader !== 'string') return null;
  const match = authHeader.match(/^Bearer\s+([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/);
  if (!match) return null;

  const parts = match[1].split('.');
  if (parts.length !== 3) return null;

  const payload = decodeBase64UrlJson(parts[1]);
  if (!payload) return null;

  const uid = typeof payload.user_id === 'string'
    ? payload.user_id
    : typeof payload.sub === 'string'
    ? payload.sub
    : '';
  if (!uid || !/^[a-zA-Z0-9_-]{3,128}$/.test(uid)) return null;

  // Enforce expiration with 60s clock skew leeway
  if (typeof payload.exp === 'number' && payload.exp + 60 < nowSeconds) {
    return null;
  }

  if (expectedProjectId) {
    if (payload.aud !== expectedProjectId) return null;
    if (payload.iss !== `https://securetoken.google.com/${expectedProjectId}`) return null;
  }

  const email = typeof payload.email === 'string' ? payload.email : null;
  return { uid, email };
}

function buildGuestAccount(req: Request): ResolvedAccount {
  const forwarded = req.headers['x-forwarded-for'];
  const rawIp =
    typeof forwarded === 'string'
      ? forwarded.split(',')[0].trim()
      : req.ip || req.socket?.remoteAddress || 'local';
  const cleanIp = String(rawIp).replace(/[^a-zA-Z0-9.:_-]/g, '').slice(0, 64) || 'local';

  return {
    accountId: `guest:${cleanIp}`,
    uid: null,
    email: null,
    isAuthenticated: false,
  };
}

export function resolveRequestAccount(req: Request): ResolvedAccount {
  const identity = parseFirebaseBearerIdentity(req.headers.authorization);
  if (identity) {
    return {
      accountId: `user:${identity.uid}`,
      uid: identity.uid,
      email: identity.email,
      isAuthenticated: true,
    };
  }

  return buildGuestAccount(req);
}

/**
 * Cryptographically verifies Firebase Auth Bearer tokens (RS256 against Google public certs).
 * Unverified or forged Bearer headers fall back to an isolated guest IP account instead of
 * trusting client-supplied JWT claims.
 */
export async function resolveRequestAccountVerified(
  req: Request,
  options?: VerifyTokenOptions
): Promise<ResolvedAccount> {
  if (typeof req.headers.authorization === 'string' && req.headers.authorization.trim()) {
    const verified = await verifyFirebaseBearerToken(req.headers.authorization, options);
    if (verified.ok) {
      return {
        accountId: `user:${verified.identity.uid}`,
        uid: verified.identity.uid,
        email: verified.identity.email,
        isAuthenticated: true,
      };
    }
  }
  return buildGuestAccount(req);
}

/**
 * Collects all configured server-side API keys for a provider without duplicates.
 * Supports single KEY, comma-separated KEYS list, and numbered KEY_1..KEY_10 env vars.
 */
export function collectProviderApiKeys(
  primaryVar: string,
  poolVar: string,
  env: NodeJS.ProcessEnv = process.env
): string[] {
  const keys: string[] = [];
  const pushClean = (val?: string) => {
    if (!val) return;
    for (const part of val.split(/[\n,;]+/)) {
      const trimmed = part.trim().replace(/^['"]|['"]$/g, '');
      if (trimmed.length > 5 && !trimmed.startsWith('MY_') && !keys.includes(trimmed)) {
        keys.push(trimmed);
      }
    }
  };

  pushClean(env[primaryVar]);
  pushClean(env[poolVar]);
  for (let i = 1; i <= 10; i++) {
    pushClean(env[`${primaryVar}_${i}`]);
  }
  return keys;
}

export function hashAccountSlot(accountId: string, poolSize: number): number {
  if (poolSize <= 1) return 0;
  let hash = 2166136261;
  for (let i = 0; i < accountId.length; i++) {
    hash ^= accountId.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return Math.abs(hash) % poolSize;
}

/**
 * Returns the provider API keys ordered specifically for this user account:
 * their dedicated sticky slot first, followed by automatic failover slots.
 */
export function selectAccountKeyOrder(keys: string[], accountId: string): string[] {
  if (keys.length <= 1) return [...keys];
  const start = hashAccountSlot(accountId, keys.length);
  return [...keys.slice(start), ...keys.slice(0, start)];
}

function getTodayUtcKey(nowMs = Date.now()): string {
  return new Date(nowMs).toISOString().slice(0, 10);
}

function getOrCreateBucket(accountId: string, nowMs = Date.now()): AccountBucket {
  const today = getTodayUtcKey(nowMs);
  let bucket = accountBuckets.get(accountId);
  if (!bucket || bucket.dayKey !== today) {
    bucket = { dayKey: today, requestsToday: 0, minuteTimestamps: [] };
    accountBuckets.set(accountId, bucket);
  }
  const cutoff = nowMs - 60_000;
  bucket.minuteTimestamps = bucket.minuteTimestamps.filter((ts) => ts > cutoff);
  return bucket;
}

/**
 * Enforces an isolated per-account fair-use rate limit so one user never throttles another user.
 */
export function checkAndRecordAccountUsage(
  account: ResolvedAccount,
  nowMs = Date.now()
): { allowed: boolean; retryAfterSec?: number; reason?: string } {
  const bucket = getOrCreateBucket(account.accountId, nowMs);
  const minuteLimit = account.isAuthenticated ? AUTH_MINUTE_LIMIT : GUEST_MINUTE_LIMIT;
  const dailyLimit = account.isAuthenticated ? AUTH_DAILY_LIMIT : GUEST_DAILY_LIMIT;

  if (bucket.requestsToday >= dailyLimit) {
    return {
      allowed: false,
      retryAfterSec: 3600,
      reason: account.isAuthenticated
        ? 'Your account reached its daily fair-use limit. It resets automatically at midnight UTC.'
        : 'Guest limit reached. Sign in with your Google account in Settings for a higher personal allowance.',
    };
  }

  if (bucket.minuteTimestamps.length >= minuteLimit) {
    const oldest = bucket.minuteTimestamps[0] || nowMs;
    const retryAfterSec = Math.max(2, Math.ceil((oldest + 60_000 - nowMs) / 1000));
    return {
      allowed: false,
      retryAfterSec,
      reason: `Please wait ${retryAfterSec}s before sending the next message.`,
    };
  }

  bucket.requestsToday += 1;
  bucket.minuteTimestamps.push(nowMs);
  return { allowed: true };
}

export function getAccountUsageSnapshot(
  account: ResolvedAccount,
  env: NodeJS.ProcessEnv = process.env,
  nowMs = Date.now()
): AccountUsageSnapshot {
  const bucket = getOrCreateBucket(account.accountId, nowMs);
  const groqKeys = collectProviderApiKeys('GROQ_API_KEY', 'GROQ_API_KEYS', env);
  const geminiKeys = collectProviderApiKeys('GEMINI_API_KEY', 'GEMINI_API_KEYS', env);
  const minuteLimit = account.isAuthenticated ? AUTH_MINUTE_LIMIT : GUEST_MINUTE_LIMIT;
  const dailyLimit = account.isAuthenticated ? AUTH_DAILY_LIMIT : GUEST_DAILY_LIMIT;

  return {
    accountId: account.accountId,
    authenticated: account.isAuthenticated,
    email: account.email,
    requestsToday: bucket.requestsToday,
    dailyLimit,
    minuteRemaining: Math.max(0, minuteLimit - bucket.minuteTimestamps.length),
    minuteLimit,
    groqKeyPoolSize: groqKeys.length,
    geminiKeyPoolSize: geminiKeys.length,
    assignedSlot: groqKeys.length > 0 ? hashAccountSlot(account.accountId, groqKeys.length) + 1 : 0,
    activeEngine: groqKeys.length > 0 ? 'groq' : geminiKeys.length > 0 ? 'gemini' : 'none',
  };
}

export function resetAccountUsageForTests(): void {
  accountBuckets.clear();
}
