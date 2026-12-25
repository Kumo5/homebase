import { describe, expect, it } from 'vitest';
import { t } from '@/shared/i18n';
import { dayPart, greeting } from './greeting';

const at = (day: number, hour: number, minute = 0) => new Date(2026, 11, day, hour, minute);
const PARTS = ['morning', 'day', 'evening', 'night'] as const;

describe('Begrüßung', () => {
  it('Tageszeiten: ab 5, 11, 17 und 22 Uhr', () => {
    expect([4, 5, 10, 11, 16, 17, 21, 22, 0].map((h) => dayPart(at(1, h, 59)))).toEqual(
      ['night', 'morning', 'morning', 'day', 'day', 'evening', 'evening', 'night', 'night'],
    );
  });

  it('bleibt innerhalb einer Tageszeit gleich, auch über Mitternacht', () => {
    expect(greeting(at(3, 5), 'Alex')).toBe(greeting(at(3, 10, 59), 'Alex'));
    expect(greeting(at(3, 22), 'Alex')).toBe(greeting(at(4, 4, 59), 'Alex'));
  });

  it('nie zweimal hintereinander derselbe, und alle kommen dran', () => {
    for (const hour of [8, 13, 19, 23]) {
      const texts = Array.from({ length: 200 }, (_, i) => greeting(at(i + 1, hour), null));
      expect(texts.some((x, i) => x === texts[i + 1])).toBe(false);
      expect(new Set(texts).size).toBe(t(`greeting.${dayPart(at(1, hour))}`).split('|').length);
    }
  });

  it('der Name steht vor dem Satzzeichen, ohne Namen bleibt nur der Spruch', () => {
    const texts = Array.from({ length: 60 }, (_, i) => [greeting(at(i + 1, 23), 'Alex'), greeting(at(i + 1, 23), null)]);
    expect(texts).toContainEqual(['Noch wach, Alex?', 'Noch wach?']);
    expect(texts).toContainEqual(['Ab ins Bett, Alex!', 'Ab ins Bett!']);
    expect(texts).toContainEqual(['Schlaf gut, Alex', 'Schlaf gut']);
  });

  it('kurz genug für eine Zeile mit Namen am Handy: höchstens drei Wörter und 14 Zeichen', () => {
    for (const part of PARTS) {
      for (const text of t(`greeting.${part}`).split('|')) {
        expect(text.split(' ').length, text).toBeLessThanOrEqual(3);
        expect(text.length, text).toBeLessThanOrEqual(14);
      }
    }
  });
});
