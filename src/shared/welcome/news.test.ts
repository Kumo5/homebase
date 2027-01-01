import { describe, expect, it } from 'vitest';
import { accountCreated, EDITIONS, editionsFor, isIntroDue, unreadEdition, type NewsEdition } from './news';

const everything = { write: true, modules: new Set(['calendar']) };
const point = EDITIONS.at(-1)!.points[1]!;
const edition = (id: string): NewsEdition => ({ id, points: [point] });
const OLD = '2026-12-01T00:00:00+00:00';

describe('Was ist neu', () => {
  it('jede Ausgabe: Neueste zuerst, höchstens drei Punkte', () => {
    expect(EDITIONS.map((e) => e.id)).toEqual(EDITIONS.map((e) => e.id).sort().reverse());
    for (const e of EDITIONS) {
      expect(e.id).toMatch(/^\d{4}-\d\d-\d\d$/);
      expect(e.points.length).toBeLessThanOrEqual(3);
    }
  });
  it('zeigt nur, was man nutzen kann; bleibt nichts übrig, fällt die Ausgabe weg', () => {
    const first = EDITIONS.slice(-1);
    const keys = (can: Parameters<typeof editionsFor>[1]) => editionsFor(OLD, can, first).flatMap((e) => e.points.map((p) => p.key));
    expect(keys(everything)).toEqual(['reminders', 'push', 'intro']);
    expect(keys({ ...everything, write: false })).toEqual(['push', 'intro']);
    expect(keys({ ...everything, modules: new Set() })).toEqual(['push', 'intro']);
    expect(editionsFor(OLD, { ...everything, write: false }, [{ id: '2027-01-01', points: [first[0]!.points[0]!] }])).toEqual([]);
  });
  it('neue Konten sehen nur, was nach ihnen kam; ohne Profil nichts', () => {
    const all = [edition('2027-03-01'), edition('2027-02-01')];
    expect(editionsFor('2027-02-01T10:00:00Z', everything, all).map((e) => e.id)).toEqual(['2027-03-01']);
    expect(editionsFor(undefined, everything, all)).toEqual([]);
  });
  it('höchstens fünf Ausgaben', () => {
    expect(editionsFor(OLD, everything, [7, 6, 5, 4, 3, 2].map((m) => edition(`2027-0${m}-01`)))).toHaveLength(5);
  });
  it('Karte: einmal je Ausgabe und abschaltbar', () => {
    const list = [edition('2027-03-01'), edition('2027-02-01')];
    expect(unreadEdition(list, { newsHint: true, newsSeen: '' })?.id).toBe('2027-03-01');
    expect(unreadEdition(list, { newsHint: true, newsSeen: '2027-02-01' })?.id).toBe('2027-03-01');
    expect(unreadEdition(list, { newsHint: true, newsSeen: '2027-03-01' })).toBeNull();
    expect(unreadEdition(list, { newsHint: false, newsSeen: '' })).toBeNull();
    expect(unreadEdition([], { newsHint: true, newsSeen: '' })).toBeNull();
  });
});

describe('Einführung', () => {
  it('das Ersatzprofil nach gescheitertem ersten Abgleich gilt nicht als neues Konto', () => {
    const own = { id: 'a', created_at: '2027-05-01T10:00:00Z', updated_at: '1970-01-01T00:00:00Z' };
    expect(isIntroDue(accountCreated(own), { introDone: false })).toBe(false);
    expect(isIntroDue(accountCreated({ ...own, server_updated_at: '2027-05-01T10:00:01Z' }), { introDone: false })).toBe(true);
    expect(accountCreated(undefined)).toBeUndefined();
  });
  it('von selbst nur für neue Konten und nur, bis sie erledigt ist', () => {
    const today = '2027-05-01T10:00:00Z';
    expect(isIntroDue(today, { introDone: false })).toBe(true);
    expect(isIntroDue(today, { introDone: true })).toBe(false);
    expect(isIntroDue(OLD, { introDone: false })).toBe(false);
    expect(isIntroDue(undefined, { introDone: false })).toBe(false);
  });
});
