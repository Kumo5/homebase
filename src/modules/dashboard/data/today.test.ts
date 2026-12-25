import { describe, expect, it } from 'vitest';
import { fit } from '@/shared/lib/fit';
import type { TodayPoint } from '@/shared/modules/types';
import { pointsNow, TODAY_MAX } from './today';

const point = (key: string, overAt: string | null = null, keep = false): TodayPoint => ({ key, to: '/', lead: '', text: key, overAt, keep, private: false });
const DAY = '2026-12-26';
const keys = (points: TodayPoint[]) => points.map((p) => p.key);

describe('Karte „Heute“', () => {
  it('Beendetes fällt weg, Aufgaben stehen unter den Terminen', () => {
    const points = [point('aufgaben', null, true), point('ganztägig'), point('früh', `${DAY}T09:00`), point('spät', `${DAY}T19:00`)];
    expect(keys(pointsNow(points, `${DAY}T08:59`))).toEqual(['ganztägig', 'früh', 'spät', 'aufgaben']);
    expect(keys(pointsNow(points, `${DAY}T09:00`))).toEqual(['ganztägig', 'spät', 'aufgaben']);
    // Um Mitternacht springen Tag und Uhrzeit nicht im selben Moment um
    expect(keys(pointsNow(points, '2026-12-25T23:59'))).toEqual(['ganztägig', 'früh', 'spät', 'aufgaben']);
  });
  it('mehr als fünf Punkte: vier Zeilen und der Rest gezählt, die Aufgaben bleiben', () => {
    const points = [...['a', 'b', 'c', 'd', 'e'].map((k) => point(k)), point('aufgaben', null, true)];
    const { shown, more } = fit(pointsNow(points, `${DAY}T12:00`), TODAY_MAX, (p) => p.keep);
    expect(keys(shown)).toEqual(['a', 'b', 'c', 'aufgaben']);
    expect(more).toBe(2);
  });
});
