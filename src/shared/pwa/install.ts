import { useSyncExternalStore } from 'react';
import { device } from '@/shared/lib/device';

/** Nur Chrome und Verwandte kennen das Ereignis; es fehlt deshalb in den Typen von TypeScript */
type InstallEvent = Event & { prompt: () => Promise<unknown>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> };

let offer: InstallEvent | null = null;
const listeners = new Set<() => void>();
const set = (next: InstallEvent | null) => {
  offer = next;
  listeners.forEach((l) => l());
};

/** In main.tsx, vor der App: Der Browser meldet sich nur einmal, oft schon auf der Anmeldeseite */
export function catchInstall(): void {
  // Am PC reicht das Zeichen in der Adresszeile, das soll der Browser weiter selbst zeigen
  if (device() === 'pc') return;
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    set(event as InstallEvent);
  });
}

/** Fragt den Browser nach dem Installieren; null = er bietet es nicht an, dann hilft nur die Anleitung. Ergebnis: wurde zugestimmt? */
export function useInstall(): (() => Promise<boolean>) | null {
  const current = useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => offer,
  );
  if (!current) return null;
  return async () => {
    await current.prompt();
    const { outcome } = await current.userChoice;
    // Jedes Angebot gilt nur einmal
    set(null);
    return outcome === 'accepted';
  };
}
