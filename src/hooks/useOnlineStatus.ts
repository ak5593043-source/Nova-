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

export function useOnlineStatus(): boolean {
  const [isOnline, setIsOnline] = useState<boolean>(() => readOnlineState());

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    const prevNativeCallback = window.__onNovaNetworkChange;
    window.__onNovaNetworkChange = (online: boolean) => {
      setIsOnline(Boolean(online));
      prevNativeCallback?.(online);
    };

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      if (window.__onNovaNetworkChange) {
        window.__onNovaNetworkChange = prevNativeCallback;
      }
    };
  }, []);

  return isOnline;
}
