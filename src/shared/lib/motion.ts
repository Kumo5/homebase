/** Kurze Bewegungen als Antwort auf eine Handlung (docs/DESIGN.md §3). Bei „Bewegungen reduzieren“ geschieht nichts. */
export const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export function animate(element: Element, frames: Keyframe[], duration = 200): void {
  if (!calm()) element.animate(frames, { duration, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });
}
