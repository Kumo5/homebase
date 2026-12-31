import type { PhoneSize } from '@/shared/modules/layout';
import type { TileSize } from '@/shared/modules/types';
import type { Span } from './places';

/** Wo angefasst wurde: seitliche Kante, untere Kante oder Ecke */
export type Grip = 'x' | 'y' | 'c';

/** Auf welche feste Größe es beim Ziehen einrastet. `pulled` = gezogene Breite und Höhe in Feldern; Zwischengrößen gibt es nicht. */
export function snapSize<S extends string>(sizes: readonly S[], from: S, spanOf: (size: S) => Span, pulled: Span, grip: Grip): S {
  const [fw, fh] = spanOf(from);
  const cost = (size: S) => {
    const [w, h] = spanOf(size);
    const dx = Math.abs(w - pulled[0]);
    const dy = Math.abs(h - pulled[1]);
    if (grip === 'c') return dx + dy;
    // An einer Kante zählt nur ihre Richtung; bei Gleichstand bleibt die andere, wie sie ist
    return grip === 'x' ? dx + Math.abs(h - fh) * 0.05 : dy + Math.abs(w - fw) * 0.05;
  };
  return sizes.reduce((best, size) => (cost(size) < cost(best) ? size : best), from);
}

/** Größen auf Handy und iPad in Feldern. `roomy`: genug Platz für die Maße vom iPad, sonst gehen Breit und Groß über die ganze Breite */
export function phoneSpan(size: PhoneSize, columns: number, roomy: boolean): Span {
  const full = roomy ? 4 : columns;
  if (size === 'icon') return [1, 1];
  // Bei fünf Spalten am Handy wären zwei zu schmal zum Lesen
  if (size === 'widget') return [!roomy && columns === 5 ? 3 : 2, 2];
  if (size === 'half') return [2, 1];
  if (size === 'bar' || size === 'compact') return [columns, 1];
  return [full, size === 'large' ? 4 : 2];
}
/** Diese sind niedriger als ein Symbol mit Namen; eine Reihe nur daraus wird flacher */
export const isThin = (size: PhoneSize) => size === 'half' || size === 'bar' || size === 'compact';

export const tileSpan = (size: TileSize, columns: number): Span => [Math.min(columns, size === 'small' ? 1 : 2), size === 'large' ? 2 : 1];
