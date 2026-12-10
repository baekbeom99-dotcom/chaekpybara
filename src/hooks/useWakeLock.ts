import { useCallback, useEffect, useRef, useState } from 'react';

export function useWakeLock() {
  const sentinelRef = useRef<WakeLockSentinel | null>(null);
  const desiredRef = useRef(false);
  const [isLocked, setIsLocked] = useState(false);

  const requestWakeLock = useCallback(async () => {
    desiredRef.current = true;
    if (!('wakeLock' in navigator)) {
      return;
    }
    try {
      const sentinel = await navigator.wakeLock.request('screen');
      sentinelRef.current = sentinel;
      setIsLocked(true);
      sentinel.addEventListener('release', () => {
        sentinelRef.current = null;
        setIsLocked(false);
      });
    } catch {
      setIsLocked(false);
    }
  }, []);

  const releaseWakeLock = useCallback(async () => {
    desiredRef.current = false;
    if (sentinelRef.current) {
      try {
        await sentinelRef.current.release();
      } catch {
        // Ignore release errors
      }
      sentinelRef.current = null;
      setIsLocked(false);
    }
  }, []);

  useEffect(() => {
    const onVisibilityChange = () => {
      if (desiredRef.current && document.visibilityState === 'visible' && !sentinelRef.current) {
        void requestWakeLock();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      void releaseWakeLock();
    };
  }, [releaseWakeLock, requestWakeLock]);

  return { isLocked, requestWakeLock, releaseWakeLock };
}
