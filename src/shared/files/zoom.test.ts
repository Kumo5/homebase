import { describe, expect, it } from 'vitest';
import { fitted, follow, keepInside, MAX_SCALE, WHOLE, zoomTo } from './zoom';

const area = { width: 360, height: 600 };
const photo = { width: 1600, height: 1200 };

describe('Foto-Zoom', () => {
  it('passt Hoch- und Querformat ganz ein, auch kleine Bilder', () => {
    expect(fitted(photo, area)).toEqual({ width: 360, height: 270 });
    expect(fitted({ width: 100, height: 300 }, area)).toEqual({ width: 200, height: 600 });
    expect(fitted({ width: 0, height: 0 }, area)).toEqual({ width: 0, height: 0 });
  });

  it('die angetippte Stelle bleibt unter dem Finger', () => {
    const at = { x: 100, y: -50 };
    const near = zoomTo({ scale: 2, x: 30, y: 10 }, 4, at);
    // Stelle im Foto: (Bildschirm − Verschiebung) / Vergrößerung
    expect([(at.x - near.x) / near.scale, (at.y - near.y) / near.scale]).toEqual([(100 - 30) / 2, (-50 - 10) / 2]);
  });

  it('nie kleiner als ganz, nie größer als erlaubt, nie über den Rand', () => {
    expect(keepInside({ scale: 0.4, x: 50, y: 50 }, photo, area)).toEqual(WHOLE);
    expect(keepInside({ scale: 99, x: 0, y: 0 }, photo, area).scale).toBe(MAX_SCALE);
    // 2-fach: 720 × 540, also seitlich 180 Spielraum, in der Höhe passt es ganz hinein
    expect(keepInside({ scale: 2, x: 999, y: -999 }, photo, area)).toEqual({ scale: 2, x: 180, y: 0 });
  });

  it('ein Finger verschiebt, zwei vergrößern um ihre Mitte', () => {
    expect(follow({ scale: 2, x: 5, y: 5 }, [{ x: 0, y: 0 }], [{ x: 20, y: -10 }])).toEqual({ scale: 2, x: 25, y: -5 });
    const start = [{ x: -50, y: 0 }, { x: 50, y: 0 }];
    expect(follow(WHOLE, start, [{ x: -100, y: 0 }, { x: 100, y: 0 }])).toEqual({ scale: 2, x: 0, y: 0 });
    expect(follow(WHOLE, start, [{ x: -90, y: 30 }, { x: 110, y: 30 }])).toEqual({ scale: 2, x: 10, y: 30 });
    expect(follow(WHOLE, [], [])).toEqual(WHOLE);
    // Beide Finger auf derselben Stelle: keine Teilung durch null
    expect(Number.isFinite(follow(WHOLE, [{ x: 1, y: 1 }, { x: 1, y: 1 }], start).scale)).toBe(true);
  });
});
