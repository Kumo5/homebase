import { useCallback, useSyncExternalStore } from 'react';
import { device } from './device';

/** Gilt die Medien-Abfrage gerade? Reagiert auf Drehen und Fenstergröße. */
export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (listener: () => void) => {
      const media = window.matchMedia(query);
      media.addEventListener('change', listener);
      return () => media.removeEventListener('change', listener);
    },
    [query],
  );
  return useSyncExternalStore(subscribe, () => window.matchMedia(query).matches);
}

/** Schmaler Bildschirm: Hier geht es nur um den Platz, nicht um das Gerät (Grenze wie `md` in Tailwind) */
export const useIsNarrow = () => !useMediaQuery('(min-width: 48rem)');

/** Bedienung wie am Handy, mit Homescreen und Haus-Symbol: Handy, iPad und sehr schmale Fenster am PC. In CSS die Variante `app:` */
export const useIsApp = () => useIsNarrow() || device() !== 'pc';

/** Genug Platz für zwei Spalten in einem Bereich. Nur am PC: Am iPad sieht jeder Bereich aus wie am Handy (Wunsch vom 2026-12-26) */
export const useIsWidePc = () => useMediaQuery('(min-width: 64rem)') && device() === 'pc';
