import { useEffect, useState } from 'react';

/**
 * Hält den Bildschirm an, solange `active` ist (Einkaufsmodus). Nutzt die Screen Wake Lock API,
 * wo der Browser sie kann (Chrome/Edge/Android, Safari ab iOS 16.4). Sonst passiert einfach nichts.
 * Der Browser gibt die Sperre frei, wenn die App in den Hintergrund geht → beim Zurückkommen neu anfragen.
 * Rückgabe: true, wenn der Bildschirm gerade wirklich angehalten wird.
 */
export function useWakeLock(active: boolean): boolean {
  const [held, setHeld] = useState(false);

  useEffect(() => {
    if (!active || !('wakeLock' in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let stopped = false;

    const request = async () => {
      if (stopped || document.visibilityState !== 'visible') return;
      try {
        const sentinel = await navigator.wakeLock.request('screen');
        if (stopped) {
          // Einkaufsmodus wurde verlassen, während die Anfrage lief → sofort wieder freigeben
          void sentinel.release().catch(() => undefined);
          return;
        }
        lock = sentinel;
        setHeld(true);
        lock.addEventListener('release', () => setHeld(false));
      } catch {
        setHeld(false); // z. B. Energiesparmodus: dann eben ohne
      }
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible' && (!lock || lock.released)) void request();
    };

    void request();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      stopped = true;
      document.removeEventListener('visibilitychange', onVisible);
      void lock?.release().catch(() => undefined);
      setHeld(false);
    };
  }, [active]);

  return held;
}
