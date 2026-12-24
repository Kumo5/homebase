import { useCallback, useLayoutEffect, useRef } from 'react';

/** Gleichbleibende Funktion, die immer den neuesten Stand benutzt: für Zeilen, die nur bei eigener Änderung neu zeichnen */
export function useStable<A extends unknown[]>(fn: (...args: A) => void): (...args: A) => void {
  const latest = useRef(fn);
  useLayoutEffect(() => {
    latest.current = fn;
  });
  return useCallback((...args: A) => latest.current(...args), []);
}

/** Gleiche Felder mit denselben Werten? (nur eine Ebene) */
export function sameFields<T extends object>(a: T, b: T): boolean {
  if (a === b) return true;
  const keys = Object.keys(a) as (keyof T)[];
  return keys.length === Object.keys(b).length && keys.every((key) => Object.is(a[key], b[key]));
}
