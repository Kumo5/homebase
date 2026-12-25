import { describe, expect, it } from 'vitest';
import { modules } from '@/app/modules';
import { tileSizeOf } from '@/shared/modules/layout';
import type { TileSize } from '@/shared/modules/types';
import { pulledSize, type Grip } from './resize';

const ALL: TileSize[] = ['small', 'wide', 'large'];
const pull = (from: TileSize, grip: Grip, dx: number, dy = 0, more: { right?: number; below?: number; allowed?: TileSize[] } = {}) =>
  pulledSize({ from, grip, dx, dy, column: 300, row: 348, right: more.right ?? 600, below: more.below ?? 600 }, more.allowed ?? ALL);

describe('Kachelgröße durch Ziehen', () => {
  it('ein kleiner Ruck ändert nichts', () => {
    for (const size of ALL) for (const grip of ['edge', 'corner'] as const) expect(pull(size, grip, 20, -20)).toBe(size);
  });

  it('rechte Kante: nur die Breite', () => {
    expect(pull('small', 'edge', 120, 300)).toBe('wide');
    expect(pull('wide', 'edge', -120)).toBe('small');
    expect(pull('large', 'edge', -120)).toBe('small');
    expect(pull('wide', 'edge', 200)).toBe('wide');
  });

  it('Ecke: auch die Höhe', () => {
    expect(pull('small', 'corner', 120)).toBe('wide');
    expect(pull('small', 'corner', 0, 150)).toBe('large');
    expect(pull('wide', 'corner', 0, 150)).toBe('large');
    expect(pull('large', 'corner', 0, -150)).toBe('wide');
    expect(pull('large', 'corner', -150, -150)).toBe('small');
  });

  it('in der letzten Spalte reicht der wenige Platz bis zum Rand', () => {
    expect(pull('small', 'edge', 25, 0, { right: 32 })).toBe('wide');
    expect(pull('small', 'edge', 25, 0, { right: 600 })).toBe('small');
  });

  it('was es für den Bereich nicht gibt, rastet nicht ein', () => {
    expect(pull('small', 'corner', 0, 150, { allowed: ['small', 'wide'] })).toBe('small');
  });
});

it('Startgrößen: nur der Kalender beginnt breit, Finanzen klein (Wunsch vom 2026-12-26)', () => {
  const start = Object.fromEntries(modules.filter((m) => m.dashboardTile).map((m) => [m.id, tileSizeOf(m, {})]));
  expect(start).toMatchObject({ calendar: 'wide', finance: 'small' });
  expect(Object.values(start).filter((size) => size !== 'small')).toEqual(['wide']);
});
