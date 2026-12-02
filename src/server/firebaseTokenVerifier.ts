import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Request } from 'express';

const GOOGLE_FIREBASE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

const CLOCK_SKEW_SECONDS = 60;
const MIN_CACHE_TTL_MS = 60_000;
const MAX_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const DEFAULT_CACHE_TTL_MS = 5 * 60 * 1000;
const FORCE_REFRESH_COOLDOWN_MS = 30_000;

export type PublicKeyMap = Record<string, string>;
export type KeyProvider = (forceRefresh: boolean) => Promise<PublicKeyMap>;

export interface VerifiedFirebaseIdentity {
  uid: string;
  email: string | null;
}

export type TokenVerificationResult =
  | { ok: true; identity: VerifiedFirebaseIdentity }
  | { ok: false; reason: string };

export interface VerifyTokenOptions {
  expectedProjectId?: string | null;
  nowSeconds?: number;
  keyProvider?: KeyProvider;
}

export type ConfigAuthorizationResult =
  | { allowed: true; identity: VerifiedFirebaseIdentity | null }
  | { allowed: false; status: 401 | 403; error: string };

let cachedProjectId: string | null | undefined;
let cachedCerts: PublicKeyMap | null = null;
let cachedCertsExpiresAt = 0;
let lastForcedRefreshAt = 0;
let inflightCertFetch: Promise<PublicKeyMap> | null = null;

export function getFirebaseProjectId(): string | null {
  if (process.env.FIREBASE_PROJECT_ID && process.env.FIREBASE_PROJECT_ID.trim()) {
    return process.env.FIREBASE_PROJECT_ID.trim();
  }
  if (cachedProjectId !== undefined) return cachedProjectId;
  try {
    const cfgPath = path.join(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(cfgPath)) {
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
      if (parsed && typeof parsed.projectId === 'string' && parsed.projectId.trim()) {
        const projectId = parsed.projectId.trim();
        cachedProjectId = projectId;
        return projectId;
      }
    }
  } catch {
    // Ignore config read errors
  }
  cachedProjectId = null;
  return null;
}

function parseMaxAgeMs(cacheControlHeader: string | null): number {
  if (!cacheControlHeader) return DEFAULT_CACHE_TTL_MS;
  const match = cacheControlHeader.match(/max-age=(\d+)/i);
  if (!match) return DEFAULT_CACHE_TTL_MS;
  const seconds = parseInt(match[1], 10);
  if (!Number.isFinite(seconds) || seconds <= 0) return DEFAULT_CACHE_TTL_MS;
  return Math.min(MAX_CACHE_TTL_MS, Math.max(MIN_CACHE_TTL_MS, seconds * 1000));
}

async function fetchGoogleFirebaseCerts(forceRefresh = false): Promise<PublicKeyMap> {
  const now = Date.now();
  if (!forceRefresh && cachedCerts && now < cachedCertsExpiresAt) {
    return cachedCerts;
  }

  if (forceRefresh && cachedCerts && now - lastForcedRefreshAt < FORCE_REFRESH_COOLDOWN_MS) {
    return cachedCerts;
  }

  if (inflightCertFetch) {
    return inflightCertFetch;
  }

  if (forceRefresh) {
    lastForcedRefreshAt = now;
  }

  inflightCertFetch = (async () => {
    try {
      const response = await fetch(GOOGLE_FIREBASE_CERTS_URL, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(5000),
      });
      if (!response.ok) {
        throw new Error(`Cert endpoint returned HTTP ${response.status}`);
      }
      const data = (await response.json()) as unknown;
      if (!data || typeof data !== 'object' || Array.isArray(data)) {
        throw new Error('Unexpected certificate payload format');
      }
      const certMap: PublicKeyMap = {};
      for (const [kid, pem] of Object.entries(data as Record<string, unknown>)) {
        if (typeof kid === 'string' && typeof pem === 'string' && pem.includes('BEGIN')) {
          certMap[kid] = pem;
        }
      }
      if (Object.keys(certMap).length === 0) {
        throw new Error('No valid public certificates returned');
      }
      cachedCerts = certMap;
      cachedCertsExpiresAt = Date.now() + parseMaxAgeMs(response.headers.get('cache-control'));
      return certMap;
    } catch (err) {
      if (cachedCerts) {
        return cachedCerts;
      }
      throw err;
    } finally {
      inflightCertFetch = null;
    }
  })();

  return inflightCertFetch;
}

function decodeBase64UrlJson(segment: string): Record<string, unknown> | null {
  try {
    const raw = Buffer.from(segment, 'base64url').toString('utf8');
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function verifyRs256Signature(
  signingInput: string,
  signatureB64Url: string,
  publicKeyOrCertPem: string
): boolean {
  try {
    const signatureBytes = Buffer.from(signatureB64Url, 'base64url');
    if (signatureBytes.length === 0) return false;
    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(signingInput);
    verifier.end();
    return verifier.verify(publicKeyOrCertPem, signatureBytes);
  } catch {
    return false;
  }
}

/**
 * Cryptographically verifies a Firebase Auth ID token (RS256) against Google's public X.509 certificates.
 * Validates algorithm, key ID, RSA-SHA256 signature, project audience, issuer, subject UID, iat, auth_time, and exp.
 */
export async function verifyFirebaseBearerToken(
  authHeader: string | undefined,
  options: VerifyTokenOptions = {}
): Promise<TokenVerificationResult> {
  if (!authHeader || typeof authHeader !== 'string') {
    return { ok: false, reason: 'Missing Authorization header' };
  }

  const match = authHeader.trim().match(/^Bearer\s+([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)$/);
  if (!match) {
    return { ok: false, reason: 'Malformed Bearer JWT format' };
  }

  const [, headerB64, payloadB64, signatureB64] = match;
  const header = decodeBase64UrlJson(headerB64);
  if (!header) {
    return { ok: false, reason: 'Invalid JWT header' };
  }

  if (header.alg !== 'RS256') {
    return { ok: false, reason: 'Unsupported JWT algorithm' };
  }

  const kid = typeof header.kid === 'string' ? header.kid.trim() : '';
  if (!kid || kid.length > 128) {
    return { ok: false, reason: 'Missing JWT key identifier' };
  }

  const payload = decodeBase64UrlJson(payloadB64);
  if (!payload) {
    return { ok: false, reason: 'Invalid JWT payload' };
  }

  const projectId =
    options.expectedProjectId !== undefined ? options.expectedProjectId : getFirebaseProjectId();
  if (!projectId) {
    return { ok: false, reason: 'Firebase project ID is not configured on server' };
  }

  const nowSeconds = options.nowSeconds ?? Math.floor(Date.now() / 1000);

  if (payload.aud !== projectId) {
    return { ok: false, reason: 'Token audience mismatch' };
  }

  if (payload.iss !== `https://securetoken.google.com/${projectId}`) {
    return { ok: false, reason: 'Token issuer mismatch' };
  }

  if (typeof payload.exp !== 'number' || !Number.isFinite(payload.exp)) {
    return { ok: false, reason: 'Missing token expiration' };
  }
  if (payload.exp + CLOCK_SKEW_SECONDS < nowSeconds) {
    return { ok: false, reason: 'Token expired' };
  }

  if (typeof payload.iat !== 'number' || !Number.isFinite(payload.iat)) {
    return { ok: false, reason: 'Missing token issued-at timestamp' };
  }
  if (payload.iat - CLOCK_SKEW_SECONDS > nowSeconds) {
    return { ok: false, reason: 'Token issued in the future' };
  }

  if (payload.auth_time !== undefined) {
    if (
      typeof payload.auth_time !== 'number' ||
      !Number.isFinite(payload.auth_time) ||
      payload.auth_time - CLOCK_SKEW_SECONDS > nowSeconds
    ) {
      return { ok: false, reason: 'Invalid token auth_time' };
    }
  }

  const sub = typeof payload.sub === 'string' ? payload.sub : '';
  if (!sub || !/^[a-zA-Z0-9_-]{3,128}$/.test(sub)) {
    return { ok: false, reason: 'Invalid token subject' };
  }

  if (payload.user_id !== undefined && payload.user_id !== sub) {
    return { ok: false, reason: 'Token user_id does not match subject' };
  }

  const keyProvider = options.keyProvider ?? fetchGoogleFirebaseCerts;
  let keys: PublicKeyMap;
  try {
    keys = await keyProvider(false);
  } catch {
    return { ok: false, reason: 'Unable to load Firebase signing certificates' };
  }

  let certPem = keys[kid];
  if (!certPem) {
    try {
      keys = await keyProvider(true);
      certPem = keys[kid];
    } catch {
      return { ok: false, reason: 'Unable to refresh Firebase signing certificates' };
    }
  }

  if (!certPem) {
    return { ok: false, reason: 'Unknown token signing key ID' };
  }

  const signingInput = `${headerB64}.${payloadB64}`;
  if (!verifyRs256Signature(signingInput, signatureB64, certPem)) {
    return { ok: false, reason: 'Invalid token signature' };
  }

  const email = typeof payload.email === 'string' && payload.email.trim() ? payload.email.trim() : null;
  return {
    ok: true,
    identity: { uid: sub, email },
  };
}

function getRequestHost(req: Pick<Request, 'headers'>): string {
  const raw = String(req.headers['x-forwarded-host'] || req.headers.host || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  return raw;
}

function isSameHostUrl(rawUrl: string, host: string): boolean {
  if (!rawUrl || !host) return false;
  try {
    const parsed = new URL(rawUrl);
    return parsed.host.toLowerCase() === host;
  } catch {
    return false;
  }
}

/**
 * Authorizes sensitive provider configuration mutations (POST /api/providers/config, DELETE /api/providers/config/:id).
 * Rules:
 * - If Authorization header is present, it MUST cryptographically verify as a valid Firebase ID token (401 otherwise).
 * - Unauthenticated cross-origin requests (including https://appassets.androidplatform.net) are ALWAYS rejected (401).
 * - Unauthenticated requests are only permitted for strict same-origin web requests.
 */
export async function authorizeProviderConfigRequest(
  req: Pick<Request, 'headers'>,
  options: VerifyTokenOptions = {}
): Promise<ConfigAuthorizationResult> {
  const authHeader =
    typeof req.headers.authorization === 'string' ? req.headers.authorization.trim() : '';

  if (authHeader) {
    const verified = await verifyFirebaseBearerToken(authHeader, options);
    if (!verified.ok) {
      return {
        allowed: false,
        status: 401,
        error: 'Authentication required: invalid or expired Firebase ID token.',
      };
    }
    return { allowed: true, identity: verified.identity };
  }

  const host = getRequestHost(req);
  const origin = typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';
  const secFetchSite =
    typeof req.headers['sec-fetch-site'] === 'string'
      ? req.headers['sec-fetch-site'].trim().toLowerCase()
      : '';

  if (secFetchSite === 'cross-site') {
    return {
      allowed: false,
      status: 401,
      error: 'Authentication required for cross-origin provider configuration.',
    };
  }

  if (origin) {
    if (!isSameHostUrl(origin, host)) {
      return {
        allowed: false,
        status: 401,
        error: 'Authentication required for cross-origin provider configuration.',
      };
    }
    return { allowed: true, identity: null };
  }

  const referer = typeof req.headers.referer === 'string' ? req.headers.referer.trim() : '';
  if (referer && !isSameHostUrl(referer, host)) {
    return {
      allowed: false,
      status: 403,
      error: 'Cross-origin configuration request blocked.',
    };
  }

  if (!host) {
    return {
      allowed: false,
      status: 403,
      error: 'Unable to verify request origin.',
    };
  }

  return { allowed: true, identity: null };
}

export function resetFirebaseCertCacheForTests(): void {
  cachedCerts = null;
  cachedCertsExpiresAt = 0;
  lastForcedRefreshAt = 0;
  inflightCertFetch = null;
}
