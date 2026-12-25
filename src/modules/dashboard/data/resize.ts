import type { TileSize } from '@/shared/modules/types';

/** Wo angefasst wurde: rechte Kante (nur Breite) oder Ecke unten rechts */
export type Grip = 'edge' | 'corner';

type Pull = {
  from: TileSize;
  grip: Grip;
  /** so weit gezogen, in px */
  dx: number;
  dy: number;
  /** Breite einer Spalte und Höhe einer kleinen Kachel */
  column: number;
  row: number;
  /** Platz bis zum Rand des Bildschirms: In der letzten Spalte ist nach rechts kaum welcher */
  right: number;
  below: number;
};

/** So viel vom Schritt genügt, damit die nächste Stufe einrastet */
const SHARE = 0.3;
const outward = (step: number, room: number) => Math.min(step * SHARE, Math.max(16, room * 0.6));

/** Auf welche Stufe die Kachel beim Ziehen einrastet. Zwischenstufen gibt es nicht. */
export function pulledSize({ from, grip, dx, dy, column, row, right, below }: Pull, allowed: readonly TileSize[]): TileSize {
  const wider = dx > outward(column, right);
  const narrower = dx < -column * SHARE;
  const taller = grip === 'corner' && dy > outward(row, below);
  const shorter = grip === 'corner' && dy < -row * SHARE;
  let next = from;
  if (from === 'large') next = narrower ? 'small' : shorter ? 'wide' : from;
  else if (taller && !narrower) next = 'large';
  else if (from === 'small') next = wider ? 'wide' : from;
  else if (narrower) next = 'small';
  return allowed.includes(next) ? next : from;
}
