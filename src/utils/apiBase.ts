/**
 * Runtime API Base Resolver & Native Android WebView Bridge Helpers.
 *
 * - On hosted web origins, API calls stay relative (`/api/...`).
 * - Inside locally bundled Android APK assets (`https://appassets.androidplatform.net`),
 *   API calls target the configured public backend origin injected via
 *   `window.__NOVA_API_BASE__`, `NovaAndroidBridge.getApiBaseUrl()`, or `VITE_API_BASE_URL`.
 * - Temporary authentication-protected AI Studio preview URLs (`ais-dev-*` / `ais-pre-*`)
 *   are never used as a production fallback for the installed Android APK.
 */

export interface NovaAndroidBridgeApi {
  startGoogleSignIn: () => void;
  signOutNative?: () => void;
  isOnline: () => boolean;
  getApiBaseUrl?: () => string;
  setSystemBarTheme?: (isDark: boolean) => void;
  saveBase64Pdf?: (base64Data: string, filename: string) => boolean;
  showKeyboard?: () => void;
  hideKeyboard?: () => void;
  showToast?: (message: string) => void;
  getAppVersion?: () => string;
}

declare global {
  interface Window {
    __NOVA_API_BASE__?: string;
    NovaAndroidBridge?: NovaAndroidBridgeApi;
    __novaFocusComposer?: () => { ok: boolean; x?: number; y?: number };
    __onNovaNetworkChange?: (online: boolean) => void;
    __onNovaKeyboardHeight?: (heightPx: number) => void;
    __onNovaKeyboardState?: (open: boolean, navBottomPx: number) => void;
    __onNovaGoogleIdToken?: (idToken: string) => void;
    __onNovaGoogleAuthError?: (message: string) => void;
  }
}

// Verified public Cloud Run production backend fallback for installed Android APKs.
// Overridden whenever NOVA_API_BASE_URL (GitHub Secret / local.properties) or VITE_API_BASE_URL is provided.
// Auth-protected AI Studio preview URLs (ais-dev-* / ais-pre-*) are always rejected.
export const DEFAULT_HOSTED_API_BASE =
  'https://jarvis-premium-personal-ai-assistant-404445835558.asia-east1.run.app';

export function normalizeApiBase(raw: string | undefined | null): string {
  if (!raw || typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (!/^https?:\/\//i.test(trimmed)) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return '';
    }
    return `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, '');
  } catch {
    return '';
  }
}

/**
 * Returns true if the URL points to an authentication-gated AI Studio temporary preview host,
 * which redirects cross-origin Android WebView API requests with HTTP 302 cookie checks.
 */
export function isAuthProtectedPreviewUrl(raw: string | undefined | null): boolean {
  const normalized = normalizeApiBase(raw);
  if (!normalized) return false;
  try {
    const host = new URL(normalized).hostname.toLowerCase();
    return /^ais-(dev|pre)-[a-z0-9.-]+\.run\.app$/i.test(host);
  } catch {
    return false;
  }
}

export function isBundledLocalOrigin(hostname: string, protocol: string): boolean {
  const host = (hostname || '').toLowerCase();
  const proto = (protocol || '').toLowerCase();
  return (
    host === 'appassets.androidplatform.net' ||
    proto === 'file:' ||
    proto === 'capacitor:' ||
    proto === 'app:'
  );
}

export function isNativeAndroidApp(): boolean {
  if (typeof window === 'undefined') return false;
  if (typeof window.NovaAndroidBridge !== 'undefined') return true;
  return isBundledLocalOrigin(window.location?.hostname || '', window.location?.protocol || '');
}

export interface ApiUrlResolveOptions {
  hostname?: string;
  protocol?: string;
  injectedBase?: string;
  envBase?: string;
  fallbackBase?: string;
  hasNativeBridge?: boolean;
}

function readRuntimeCandidateBases(opts?: ApiUrlResolveOptions): {
  bundled: boolean;
  rawInjected: string;
  rawEnv: string;
  rawFallback: string;
} {
  const hostname =
    opts?.hostname ?? (typeof window !== 'undefined' ? window.location?.hostname || '' : '');
  const protocol =
    opts?.protocol ?? (typeof window !== 'undefined' ? window.location?.protocol || '' : '');
  const hasNativeBridge =
    opts?.hasNativeBridge ??
    (typeof window !== 'undefined' && typeof window.NovaAndroidBridge !== 'undefined');

  const bundled = hasNativeBridge || isBundledLocalOrigin(hostname, protocol);

  const rawInjected =
    opts?.injectedBase ??
    (typeof window !== 'undefined'
      ? window.__NOVA_API_BASE__ || window.NovaAndroidBridge?.getApiBaseUrl?.() || ''
      : '');

  const rawEnv =
    opts?.envBase ??
    (typeof import.meta !== 'undefined'
      ? (import.meta as unknown as { env?: Record<string, string> }).env?.VITE_API_BASE_URL || ''
      : '');

  const rawFallback = opts?.fallbackBase !== undefined ? opts.fallbackBase : DEFAULT_HOSTED_API_BASE;

  return { bundled, rawInjected, rawEnv, rawFallback };
}

/**
 * Returns the validated public backend origin for bundled Android APK builds,
 * or empty string on hosted web (where relative `/api/*` paths are used) or if unconfigured.
 */
export function getConfiguredApiBase(opts?: ApiUrlResolveOptions): string {
  const { bundled, rawInjected, rawEnv, rawFallback } = readRuntimeCandidateBases(opts);
  if (!bundled) return '';

  const injectedBase = normalizeApiBase(rawInjected);
  if (injectedBase && !isAuthProtectedPreviewUrl(injectedBase)) {
    return injectedBase;
  }

  const envBase = normalizeApiBase(rawEnv);
  if (envBase && !isAuthProtectedPreviewUrl(envBase)) {
    return envBase;
  }

  const fallback = normalizeApiBase(rawFallback);
  if (fallback && !isAuthProtectedPreviewUrl(fallback)) {
    return fallback;
  }

  return '';
}

/**
 * Returns a human-readable configuration error if the Android APK does not have a valid
 * public production backend URL configured. Always returns null on hosted web browsers.
 */
export function getBundledBackendConfigError(opts?: ApiUrlResolveOptions): string | null {
  const { bundled, rawInjected, rawEnv } = readRuntimeCandidateBases(opts);
  if (!bundled) return null;

  if (getConfiguredApiBase(opts)) {
    return null;
  }

  if (isAuthProtectedPreviewUrl(rawInjected) || isAuthProtectedPreviewUrl(rawEnv)) {
    return 'This Android APK is pointing to a temporary AI Studio preview URL that requires browser login cookies. Configure your public Cloud Run backend URL in GitHub Secret NOVA_API_BASE_URL and rebuild the APK.';
  }

  return 'Android APK backend URL (NOVA_API_BASE_URL) is not configured. Set your deployed public backend URL in GitHub Secret NOVA_API_BASE_URL and rebuild the APK.';
}

export function resolveApiUrl(path: string, opts?: ApiUrlResolveOptions): string {
  if (/^https?:\/\//i.test(path)) {
    return path;
  }
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;

  const { bundled } = readRuntimeCandidateBases(opts);
  if (!bundled) {
    return normalizedPath;
  }

  const base = getConfiguredApiBase(opts);
  if (base) {
    return `${base}${normalizedPath}`;
  }

  return normalizedPath;
}

export function apiUrl(path: string): string {
  return resolveApiUrl(path);
}

export function syncNativeSystemBars(isDark: boolean): void {
  try {
    if (typeof window !== 'undefined' && window.NovaAndroidBridge?.setSystemBarTheme) {
      window.NovaAndroidBridge.setSystemBarTheme(isDark);
    }
  } catch {
    // Non-fatal outside Android WebView
  }
}

export function requestNativeKeyboard(): boolean {
  try {
    if (typeof window !== 'undefined' && window.NovaAndroidBridge?.showKeyboard) {
      window.NovaAndroidBridge.showKeyboard();
      return true;
    }
  } catch {
    // Non-fatal outside Android WebView
  }
  return false;
}

export function hideNativeKeyboard(): void {
  try {
    if (typeof window !== 'undefined' && window.NovaAndroidBridge?.hideKeyboard) {
      window.NovaAndroidBridge.hideKeyboard();
    }
  } catch {
    // Non-fatal outside Android WebView
  }
}
