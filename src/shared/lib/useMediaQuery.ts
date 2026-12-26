import { useCallback, useSyncExternalStore } from 'react';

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

/** Handy = Startseite mit Symbolen statt Seitenleiste (Grenze wie `md` in Tailwind) */
export const useIsPhone = () => !useMediaQuery('(min-width: 48rem)');
