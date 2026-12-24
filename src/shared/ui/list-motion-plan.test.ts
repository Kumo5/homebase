import { describe, expect, it } from 'vitest';
import { planMotion, type Box } from './list-motion-plan';

const view = { top: 0, bottom: 800 };
/** Zwei Karten: „offen“ mit n Zeilen und darunter „wagen“; jede Zeile 50 hoch */
function lists(open: string[], cart: string[]): Box<string>[] {
  const cards: [string, string[], number][] = [
    ['offen', open, 0],
    ['wagen', cart, open.length * 50 + 20],
  ];
  return cards.flatMap(([name, rows, top]) =>
    rows.length
      ? [
          { id: name, parent: null, card: true, top, height: rows.length * 50 },
          // Eine Zeile in einer anderen Karte ist ein neues Element mit gleichem Schlüssel
          ...rows.map((key, i) => ({ id: `${name}/${key}`, key, parent: name, top: top + i * 50, height: 50 })),
        ]
      : [],
  );
}

describe('planMotion', () => {
  it('bewegt nichts, wenn alles bleibt', () => {
    const same = lists(['a', 'b'], ['c']);
    expect(planMotion(same, same, view)).toEqual({ moves: [], fresh: [], gone: [], resized: [] });
  });

  it('Abhaken: Eintrag gleitet hinüber, die unteren rücken nach, Karten ändern ihre Höhe', () => {
    const plan = planMotion(lists(['a', 'b', 'c'], ['x']), lists(['a', 'c'], ['b', 'x']), view);
    // „wagen“ rückt 50 hoch, seine Zeilen fahren mit: b von 50 nach 120, davon übernimmt die Karte 50
    expect(plan.moves).toEqual([
      { id: 'offen/c', from: 50, to: 0, flown: false },
      { id: 'wagen', from: 50, to: 0, flown: false },
      { id: 'wagen/b', from: -120, to: 0, flown: true, source: 'offen/b' },
      { id: 'wagen/x', from: -50, to: 0, flown: false },
    ]);
    expect(plan.resized).toEqual([
      { id: 'offen', by: -50 },
      { id: 'wagen', by: 50 },
    ]);
    expect(plan.fresh).toEqual([]);
    expect(plan.gone).toEqual([]);
  });

  it('Löschen und Einfügen', () => {
    const removed = planMotion(lists(['a', 'b'], []), lists(['b'], []), view);
    expect(removed.gone.map((b) => b.id)).toEqual(['offen/a']);
    const added = planMotion(lists(['b'], []), lists(['a', 'b'], []), view);
    expect(added.fresh).toEqual(['offen/a']);
    expect(added.moves).toEqual([{ id: 'offen/b', from: -50, to: 0, flown: false }]);
  });

  it('eine ganze Gruppe fällt weg oder kommt dazu: nur die Gruppe selbst, nicht jede Zeile', () => {
    expect(planMotion(lists(['a'], ['x', 'y']), lists(['a'], []), view).gone.map((b) => b.id)).toEqual(['wagen']);
    expect(planMotion(lists(['a'], []), lists(['a'], ['x', 'y']), view).fresh).toEqual(['wagen']);
  });

  it('lange Liste: Es bewegt sich nur, was zu sehen ist; das Ziel weit unten endet am Bildschirmrand', () => {
    const many = Array.from({ length: 400 }, (_, i) => `n${i}`);
    const plan = planMotion(lists(many, ['x']), lists(many.filter((n) => n !== 'n2'), ['n2', 'x']), view);
    expect(plan.moves.length).toBeLessThan(20);
    const flown = plan.moves.find((m) => m.flown)!;
    expect(flown.id).toBe('wagen/n2');
    const top = 399 * 50 + 20;
    expect(top + flown.to).toBe(view.bottom);
  });

  it('erledigte Aufgabe entsteht aus der offenen und umgekehrt; eine wiederkehrende bleibt stehen', () => {
    const open: Box<string> = { id: 'zeile', key: 't1', parent: null, top: 0, height: 50 };
    const done: Box<string> = { id: 'fertig', key: 'c1', from: 't1', parent: null, top: 300, height: 50 };
    expect(planMotion([open], [done], view).moves).toEqual([{ id: 'fertig', from: -300, to: 0, flown: true, source: 'zeile' }]);
    expect(planMotion([done], [open], view).moves).toEqual([{ id: 'zeile', from: 300, to: 0, flown: true, source: 'fertig' }]);
    const both = planMotion([open], [open, done], view);
    expect(both.fresh).toEqual(['fertig']);
    expect(both.moves).toEqual([]);
  });
});
