import { describe, expect, it } from 'vitest';
import { heldSideways } from './orientation';

const screen = (width: number, height: number, type?: string) => ({ screen: { width, height, orientation: type ? { type } : undefined } });

describe('Handy quer gehalten', () => {
  it('nach der Haltung des Geräts', () => {
    expect(heldSideways(screen(412, 915, 'portrait-primary'))).toBe(false);
    expect(heldSideways(screen(915, 412, 'landscape-primary'))).toBe(true);
    expect(heldSideways(screen(915, 412, 'landscape-secondary'))).toBe(true);
  });
  it('ältere iPhones melden nur den Winkel, dort ist der Bildschirm immer hochkant angegeben', () => {
    expect(heldSideways({ ...screen(390, 844), orientation: 0 })).toBe(false);
    expect(heldSideways({ ...screen(390, 844), orientation: -90 })).toBe(true);
    expect(heldSideways(screen(390, 844))).toBe(false);
  });
  it('aufgeklapptes Falt-Handy: genug Platz, kein Hinweis', () => {
    expect(heldSideways(screen(884, 832, 'landscape-primary'))).toBe(false);
  });
});
