import { initializeApp } from 'firebase/app';
import {
  getAuth,
  initializeAuth,
  indexedDBLocalPersistence,
  browserLocalPersistence,
  browserPopupRedirectResolver,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithCredential,
  Auth,
  UserCredential,
} from 'firebase/auth';
import {
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentSingleTabManager,
  enableNetwork,
  disableNetwork,
  doc,
  getDocFromServer,
  Firestore,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);

function createOfflineCapableFirestore(): Firestore {
  try {
    return initializeFirestore(
      app,
      {
        localCache: persistentLocalCache({
          // Single-tab ownership avoids IndexedDB watch Target ID collisions on iframe reload / long-polling
          tabManager: persistentSingleTabManager({ forceOwnership: true }),
        }),
        experimentalForceLongPolling: true,
      },
      firebaseConfig.firestoreDatabaseId
    );
  } catch {
    // Fallback if Firestore was already initialized (e.g. hot reload) or IndexedDB unavailable
    return getFirestore(app, firebaseConfig.firestoreDatabaseId);
  }
}

export const db: Firestore = createOfflineCapableFirestore();

// Firestore starts with network enabled by default; never call enableNetwork() redundantly on boot
let lastNetworkEnabled = true;
export async function setFirestoreNetworkEnabled(enabled: boolean): Promise<void> {
  if (lastNetworkEnabled === enabled) return;
  lastNetworkEnabled = enabled;
  try {
    if (enabled) {
      await enableNetwork(db);
    } else {
      await disableNetwork(db);
    }
  } catch {
    // Non-fatal if network state already matches or client is tearing down
  }
}

function createPersistentAuth(): Auth {
  try {
    return initializeAuth(app, {
      persistence: [indexedDBLocalPersistence, browserLocalPersistence],
      popupRedirectResolver: browserPopupRedirectResolver,
    });
  } catch {
    // Fallback if Auth was already initialized (e.g., HMR)
    return getAuth(app);
  }
}

export const auth: Auth = createPersistentAuth();
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export function isSessionExpiredError(error: unknown): boolean {
  const code = (error as { code?: string })?.code || '';
  const msg = (error as { message?: string })?.message || String(error || '');
  return (
    code === 'auth/user-token-expired' ||
    code === 'auth/id-token-expired' ||
    code === 'auth/invalid-user-token' ||
    code === 'auth/user-disabled' ||
    /token.*expired|session.*expired|invalid-user-token/i.test(msg)
  );
}

export function isFirestoreOfflineError(error: unknown): boolean {
  const code = String((error as { code?: string })?.code || '').toLowerCase();
  const msg = String((error as { message?: string })?.message || error || '');
  return (
    code === 'unavailable' ||
    code === 'failed-precondition' ||
    /client is offline|could not reach cloud firestore|backend didn't respond|network-request-failed|unavailable/i.test(
      msg
    )
  );
}

export function isTransientWatchError(error: unknown): boolean {
  const msg = String((error as { message?: string })?.message || error || '');
  return /target id already exists/i.test(msg);
}

/**
 * Performs Google Sign-In reliably across both standard browsers and the locally
 * bundled Android WebView APK.
 *
 * Inside the Android APK, Google blocks embedded WebView OAuth popups (403 disallowed_useragent),
 * so we invoke the native Android Credential Manager bridge (`window.NovaAndroidBridge.startGoogleSignIn()`)
 * to retrieve a verified Google ID Token and complete Firebase Auth via `signInWithCredential`.
 */
export async function signInWithGoogleSmart(): Promise<UserCredential> {
  if (typeof window !== 'undefined' && window.NovaAndroidBridge?.startGoogleSignIn) {
    const idToken = await new Promise<string>((resolve, reject) => {
      const timeout = window.setTimeout(() => {
        cleanup();
        reject(new Error('Google Sign-In timed out. Please try again.'));
      }, 90_000);

      const cleanup = () => {
        window.clearTimeout(timeout);
        delete window.__onNovaGoogleIdToken;
        delete window.__onNovaGoogleAuthError;
      };

      window.__onNovaGoogleIdToken = (token: string) => {
        cleanup();
        if (token && token.trim()) {
          resolve(token.trim());
        } else {
          reject(new Error('Empty Google ID token returned from Android sign-in.'));
        }
      };

      window.__onNovaGoogleAuthError = (message: string) => {
        cleanup();
        const trimmed = (message || '').trim();
        const err = new Error(trimmed || 'Google Sign-In failed.') as Error & { code?: string };
        // Only treat the exact native cancellation sentinel as silent user cancel (never swallow real Play Services errors!)
        if (trimmed === '__NOVA_AUTH_CANCELLED__') {
          err.code = 'auth/popup-closed-by-user';
        }
        reject(err);
      };

      try {
        window.NovaAndroidBridge!.startGoogleSignIn();
      } catch (bridgeErr) {
        cleanup();
        reject(bridgeErr);
      }
    });

    // Ensure Firebase Auth persistence layer is fully ready before exchanging credential
    if (typeof auth.authStateReady === 'function') {
      await auth.authStateReady().catch(() => {});
    }

    const credential = GoogleAuthProvider.credential(idToken);
    return signInWithCredential(auth, credential);
  }

  return signInWithPopup(auth, googleProvider);
}

/**
 * Returns Authorization Bearer headers for the active signed-in Google user
 * so server-side AI routes automatically isolate and track each account.
 */
export async function getAuthHeaders(forceRefresh = false): Promise<Record<string, string>> {
  try {
    const current = auth.currentUser;
    if (!current) return {};
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      return {};
    }
    const token = await current.getIdToken(forceRefresh);
    return token ? { Authorization: `Bearer ${token}` } : {};
  } catch (err) {
    if (!forceRefresh && !isSessionExpiredError(err)) {
      try {
        const refreshed = await auth.currentUser?.getIdToken(true);
        if (refreshed) {
          return { Authorization: `Bearer ${refreshed}` };
        }
      } catch {
        // Fall through to warning
      }
    }
    if (isSessionExpiredError(err)) {
      console.warn('Firebase auth session expired; user will need to sign in again.');
    }
    return {};
  }
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

// Validate connection to Firestore only when online (never stall offline APK launch)
async function testConnection() {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return;
  }
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.warn('Firestore currently offline; local cache mode active.');
    }
  }
}
void testConnection();
