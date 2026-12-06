import { useEffect, useState } from 'react';

function readOnlineState(): boolean {
  if (typeof window !== 'undefined' && typeof window.NovaAndroidBridge?.isOnline === 'function') {
    try {
      return Boolean(window.NovaAndroidBridge.isOnline());
    } catch {
      // Fall back to navigator.onLine
    }
  }
  if (typeof navigator !== 'undefined' && typeof navigator.onLine === 'boolean') {
    return navigator.onLine;
  }
  return true;
}

/**
 * Automatic Online ↔ Offline connectivity hook.
 * Listens to browser online/offline events, Android ConnectivityManager bridge
 * callbacks (`window.__onNovaNetworkChange`), and tab visibility/focus changes
 * so NOVA switches seamlessly between Online Cloud AI and Offline On-Device AI.
 */
export function useOnlineStatus(): boolean {
  const [isOnline, setIsOnline] = useState<boolean>(() => readOnlineState());

  useEffect(() => {
    const syncState = () => {
      setIsOnline(readOnlineState());
    };
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        syncState();
      }
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    window.addEventListener('focus', syncState);
    document.addEventListener('visibilitychange', handleVisibility);

    const prevNativeCallback = window.__onNovaNetworkChange;
    window.__onNovaNetworkChange = (online: boolean) => {
      setIsOnline(Boolean(online));
      prevNativeCallback?.(online);
    };

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('focus', syncState);
      document.removeEventListener('visibilitychange', handleVisibility);
      if (window.__onNovaNetworkChange) {
        window.__onNovaNetworkChange = prevNativeCallback;
      }
    };
  }, []);

  return isOnline;
}
