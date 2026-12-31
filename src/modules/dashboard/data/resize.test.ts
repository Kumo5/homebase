import { describe, expect, it } from 'vitest';
import { modules } from '@/app/modules';
import { tileSizeOf } from '@/shared/modules/layout';
import type { Span } from './places';
import { snapSize } from './resize';

describe('Größe durch Ziehen', () => {
  const SIZES = ['icon', 'widget', 'wide', 'large'] as const;
  const of = (size: (typeof SIZES)[number]): Span => ({ icon: [1, 1], widget: [2, 2], wide: [4, 2], large: [4, 4] } as const)[size];
  it('rastet auf der nächsten festen Größe ein', () => {
    expect(snapSize(SIZES, 'icon', of, [1.2, 1.2], 'c')).toBe('icon');
    expect(snapSize(SIZES, 'icon', of, [1.7, 1.7], 'c')).toBe('widget');
    expect(snapSize(SIZES, 'widget', of, [3.2, 2], 'x')).toBe('wide');
    expect(snapSize(SIZES, 'wide', of, [4, 3.2], 'y')).toBe('large');
    expect(snapSize(SIZES, 'large', of, [4, 2.8], 'y')).toBe('wide');
    expect(snapSize(SIZES, 'large', of, [1, 1], 'c')).toBe('icon');
  });
  it('bleibt bei Gleichstand, wie es war', () => {
    for (const size of SIZES) for (const grip of ['x', 'y', 'c'] as const) expect(snapSize(SIZES, size, of, of(size), grip)).toBe(size);
  });
});

it('Startgrößen am PC: nur der Kalender beginnt breit, Finanzen klein (Wunsch vom 2026-12-26)', () => {
  const sizes = Object.fromEntries(modules.filter((m) => m.dashboardTile).map((m) => [m.id, tileSizeOf(m, {})]));
  expect(sizes).toMatchObject({ calendar: 'wide', finance: 'small' });
  expect(Object.values(sizes).filter((size) => size !== 'small')).toEqual(['wide']);
});
