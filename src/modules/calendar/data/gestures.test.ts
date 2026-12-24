import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  atEdge,
  axisOf,
  defaultMonthLevel,
  keepTime,
  lastHourSize,
  lastMonthLevel,
  pinchHour,
  pinchMonth,
  rememberHourSize,
  rememberMonthLevel,
  stepHour,
  stepMonth,
  swipeStep,
} from './gestures';

describe('Wischen', () => {
  it('erkennt die Richtung erst nach ein paar Pixeln; schräg nach unten bleibt Rollen', () => {
    expect([axisOf(5, 3), axisOf(20, 4), axisOf(-20, 4), axisOf(10, 10), axisOf(2, 30)]).toEqual([null, 'x', 'x', 'y', 'y']);
  });

  it('blättert bei weitem oder schnellem Wisch, sonst springt es zurück', () => {
    expect(swipeStep(-100, 0, 360)).toBe(1);
    expect(swipeStep(100, 0, 360)).toBe(-1);
    expect(swipeStep(-60, 0, 360)).toBe(0);
    expect(swipeStep(-60, -0.8, 360)).toBe(1);
    expect(swipeStep(-10, -2, 360)).toBe(0);
    // weit gezogen, aber vor dem Loslassen zurück
    expect(swipeStep(-150, 0.6, 360)).toBe(0);
  });

  it('lässt den Rand für die Zurück-Geste frei', () => {
    expect([atEdge(10, 360), atEdge(350, 360), atEdge(40, 360)]).toEqual([true, true, false]);
  });
});

describe('Zoomen', () => {
  it('Monat: Stufen mit Fingern und Knöpfen, nie über die Enden hinaus', () => {
    expect([1, 1.1, 1.6, 2.4, 9, 0.6, 0.1].map((f) => pinchMonth(1, f))).toEqual([1, 1, 2, 3, 3, 0, 0]);
    expect([stepMonth(0, -1), stepMonth(2, 1), stepMonth(3, 1)]).toEqual([0, 3, 3]);
  });

  it('Stunden: strecken in Grenzen, Knöpfe zur nächsten Größe', () => {
    expect([pinchHour(48, 1.5), pinchHour(48, 9), pinchHour(48, 0.1)]).toEqual([72, 120, 32]);
    expect([stepHour(48, 1), stepHour(72, 1), stepHour(72, -1), stepHour(32, -1), stepHour(120, 1)]).toEqual([64, 88, 64, 32, 120]);
  });

  it('die Uhrzeit unter den Fingern bleibt stehen', () => {
    // 10 Uhr liegt 80 px unter der Oberkante
    const top = keepTime(400, 80, 48, 96);
    expect(top + 80).toBe(10 * 96);
    expect(keepTime(0, 100, 48, 32)).toBe(0);
  });
});

describe('Gemerkt je Gerät', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('ohne Änderung gilt der bisherige Anblick, Unbekanntes zählt nicht', () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) });
    expect([lastMonthLevel(), lastHourSize(), defaultMonthLevel(true), defaultMonthLevel(false)]).toEqual([null, 48, 1, 2]);
    rememberMonthLevel(0);
    rememberHourSize(72);
    expect([lastMonthLevel(), lastHourSize()]).toEqual([0, 72]);
    for (const key of store.keys()) store.set(key, 'quatsch');
    expect([lastMonthLevel(), lastHourSize()]).toEqual([null, 48]);
  });

  it('gesperrter Speicher stört nicht', () => {
    vi.stubGlobal('localStorage', undefined);
    expect(() => rememberMonthLevel(2)).not.toThrow();
    expect(lastMonthLevel()).toBeNull();
  });
});
