/**
 * Runtime API Base Resolver & Native Android WebView Bridge Helpers.
 *
 * When NOVA runs on the hosted website, API calls stay relative (`/api/...`).
 * When NOVA runs from locally bundled APK assets via Android WebViewAssetLoader
 * (`https://appassets.androidplatform.net`), API calls automatically target the
 * configured backend origin (`window.__NOVA_API_BASE__` or `VITE_API_BASE_URL`).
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
  getAppVersion?: () => string;
}

declare global {
  interface Window {
    __NOVA_API_BASE__?: string;
    NovaAndroidBridge?: NovaAndroidBridgeApi;
    __novaFocusComposer?: () => { ok: boolean; x?: number; y?: number };
    __onNovaNetworkChange?: (online: boolean) => void;
    __onNovaGoogleIdToken?: (idToken: string) => void;
    __onNovaGoogleAuthError?: (message: string) => void;
  }
}

export const DEFAULT_HOSTED_API_BASE =
  'https://ais-pre-nlooqgpt6pw5fyaprkznki-140620730453.asia-east1.run.app';

export function normalizeApiBase(raw: string | undefined | null): string {
  if (!raw || typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (!/^https?:\/\//i.test(trimmed)) return '';
  return trimmed.replace(/\/+$/, '');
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

export function resolveApiUrl(
  path: string,
  opts?: {
    hostname?: string;
    protocol?: string;
    injectedBase?: string;
    envBase?: string;
    hasNativeBridge?: boolean;
  }
): string {
  if (/^https?:\/\//i.test(path)) {
    return path;
  }
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;

  const hostname =
    opts?.hostname ?? (typeof window !== 'undefined' ? window.location?.hostname || '' : '');
  const protocol =
    opts?.protocol ?? (typeof window !== 'undefined' ? window.location?.protocol || '' : '');
  const hasNativeBridge =
    opts?.hasNativeBridge ??
    (typeof window !== 'undefined' && typeof window.NovaAndroidBridge !== 'undefined');

  const bundled = hasNativeBridge || isBundledLocalOrigin(hostname, protocol);
  if (!bundled) {
    return normalizedPath;
  }

  const injectedBase = normalizeApiBase(
    opts?.injectedBase ??
      (typeof window !== 'undefined'
        ? window.__NOVA_API_BASE__ || window.NovaAndroidBridge?.getApiBaseUrl?.()
        : '')
  );
  if (injectedBase) {
    return `${injectedBase}${normalizedPath}`;
  }

  const envBase = normalizeApiBase(
    opts?.envBase ??
      (typeof import.meta !== 'undefined'
        ? (import.meta as unknown as { env?: Record<string, string> }).env?.VITE_API_BASE_URL
        : '')
  );
  if (envBase) {
    return `${envBase}${normalizedPath}`;
  }

  return `${DEFAULT_HOSTED_API_BASE}${normalizedPath}`;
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
