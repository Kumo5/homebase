/** Rechnen für das Wischen (shared/ui/gesture-zone.tsx) */

/** Am Bildschirmrand liegt die Zurück-Geste von Handy und iPad */
const EDGE_PX = 24;
export const atEdge = (x: number, screenWidth: number) => x < EDGE_PX || x > screenWidth - EDGE_PX;

/** Wohin will der Finger? null = noch nicht zu erkennen */
export function axisOf(dx: number, dy: number): 'x' | 'y' | null {
  if (Math.hypot(dx, dy) < 8) return null;
  return Math.abs(dx) > Math.abs(dy) * 1.2 ? 'x' : 'y';
}

/** Weit oder schnell genug gewischt? Nach links = weiter. `speed` in Pixeln je Millisekunde mit Richtung. */
export function swipeStep(dx: number, speed: number, width: number): 1 | -1 | 0 {
  const flick = Math.abs(dx) >= 30 && Math.abs(speed) >= 0.4 && Math.sign(speed) === Math.sign(dx);
  // Zurückgezogen, bevor man losließ: doch nicht
  const back = Math.abs(speed) >= 0.4 && Math.sign(speed) !== Math.sign(dx);
  if (!flick && (back || Math.abs(dx) < width / 4)) return 0;
  return dx < 0 ? 1 : -1;
}
