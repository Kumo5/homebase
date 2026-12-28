import { describe, expect, it } from 'vitest';
import { atEdge, axisOf, swipeStep } from './swipe';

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
