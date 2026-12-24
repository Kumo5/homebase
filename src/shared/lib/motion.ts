import { useLayoutEffect, useRef } from 'react';

/** Kurze Bewegungen als Antwort auf eine Handlung (docs/DESIGN.md §3). Bei „Bewegungen reduzieren“ geschieht nichts. */
export const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export const EASING = 'cubic-bezier(0.22, 1, 0.36, 1)';

export function animate(element: Element, frames: Keyframe[], duration = 200): void {
  if (!calm()) element.animate(frames, { duration, easing: EASING });
}

/** Der Haken im Kästchen zeichnet sich, vom kurzen Strich links unten nach rechts oben */
export function drawCheck(within: Element): void {
  const path = within.querySelector('[data-check] path');
  // Das Symbol ist rechts oben angefangen gezeichnet (Länge knapp 23), deshalb rückwärts aufdecken
  if (path) animate(path, [{ strokeDasharray: '24', strokeDashoffset: '-24' }, { strokeDasharray: '24', strokeDashoffset: '0' }]);
}

/** Neuer Inhalt blendet kurz ein, wenn sich `key` ändert (Bereich, Reiter); beim ersten Anzeigen steht er gleich da */
export function useFadeOnChange<T extends Element>(key: string) {
  const ref = useRef<T>(null);
  const shown = useRef(key);
  useLayoutEffect(() => {
    if (shown.current === key) return;
    shown.current = key;
    if (ref.current) animate(ref.current, [{ opacity: 0 }, { opacity: 1 }], 160);
  }, [key]);
  return ref;
}
