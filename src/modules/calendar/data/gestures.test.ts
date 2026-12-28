import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  defaultMonthLevel,
  keepTime,
  lastHourSize,
  lastMonthLevel,
  pinchHour,
  monthSizes,
  rememberHourSize,
  rememberMonthLevel,
  stepHour,
  stepMonth,
  snapMonth,
  titlesIn,
} from './gestures';

describe('Zoomen', () => {
  it('Monat: Griff rastet bei der nächsten Stufe ein, mit Schwung eine weiter', () => {
    const sizes = monthSizes(5, 48, 520);
    expect(sizes).toEqual([48, 240, 520]);
    // wenig Platz (Handy quer): der große Monat bleibt lesbar
    expect(monthSizes(6, 48, 200)[2]).toBe(432);
    expect([60, 200, 300, 400, 520].map((h) => snapMonth(sizes, h, 0))).toEqual([0, 1, 1, 2, 2]);
    expect([snapMonth(sizes, 250, 0.8), snapMonth(sizes, 230, -0.8), snapMonth(sizes, 48, -2), snapMonth(sizes, 520, 2)]).toEqual([2, 0, 0, 2]);
    expect([stepMonth(0, -1), stepMonth(1, 1), stepMonth(2, 1)]).toEqual([0, 2, 2]);
  });

  it('Monat: Titel erst, wenn sie hineinpassen', () => {
    expect([48, 72, 104].map((px) => titlesIn(px, 18))).toEqual([0, 2, 3]);
  });

  it('Stunden: strecken in Grenzen, Knöpfe zur nächsten Größe', () => {
    expect([pinchHour(48, 1.5), pinchHour(48, 9), pinchHour(48, 0.1)]).toEqual([72, 200, 24]);
    expect([stepHour(48, 1), stepHour(80, 1), stepHour(80, -1), stepHour(24, -1), stepHour(200, 1)]).toEqual([72, 120, 72, 24, 200]);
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
    rememberMonthLevel(2);
    // Eine Woche wird nicht gemerkt: Der Kalender beginnt immer mit einem ganzen Monat
    rememberMonthLevel(0);
    rememberHourSize(72);
    expect([lastMonthLevel(), lastHourSize()]).toEqual([2, 72]);
    for (const key of store.keys()) store.set(key, 'quatsch');
    expect([lastMonthLevel(), lastHourSize()]).toEqual([null, 48]);
  });

  it('gesperrter Speicher stört nicht', () => {
    vi.stubGlobal('localStorage', undefined);
    expect(() => rememberMonthLevel(2)).not.toThrow();
    expect(lastMonthLevel()).toBeNull();
  });
});
