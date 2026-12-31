import { describe, expect, it } from 'vitest';
import { hit, nearestSpot, placed, reading, rowsOf, samePlaces, settle, spotsOf, stepped, type Boxes, type Span, withSpots } from './places';

const SPANS: Record<string, Span> = { bar: [4, 1], cal: [2, 2], big: [4, 4], wide: [4, 2] };
const span = (id: string): Span => SPANS[id] ?? [1, 1];
const START = ['bar', 'cal', 'a', 'b', 'c', 'd', 'e', 'f'];
const start = placed(START, undefined, span, 4);

function sound(boxes: Boxes, columns: number) {
  const all = Object.values(boxes);
  for (const [i, a] of all.entries()) {
    expect(a.r >= 0 && a.c >= 0 && a.c + a.w <= columns).toBe(true);
    for (const b of all.slice(i + 1)) expect(hit(a, b)).toBe(false);
  }
  for (let r = 0; r < rowsOf(boxes); r++) expect(all.some((b) => b.r <= r && r < b.r + b.h)).toBe(true);
}

describe('Feste Plätze', () => {
  it('ohne gespeicherte Plätze steht alles wie bisher: der Reihe nach, Lücken werden gefüllt', () => {
    expect(spotsOf(start)).toEqual({ bar: [0, 0], cal: [1, 0], a: [1, 2], b: [1, 3], c: [2, 2], d: [2, 3], e: [3, 0], f: [3, 1] });
    expect(reading(start)).toEqual(['bar', 'cal', 'a', 'b', 'c', 'd', 'e', 'f']);
  });

  it('gespeicherte Plätze bleiben genau so, auch mit Lücken', () => {
    const spots = { a: [0, 3], b: [1, 0], cal: [2, 1] } as const;
    expect(spotsOf(placed(['a', 'b', 'cal'], spots, span, 4))).toEqual(spots);
  });

  it('jede Stelle ist erreichbar, und nichts überlappt', () => {
    for (const id of START) {
      const [w] = span(id);
      for (let r = 0; r <= rowsOf(start); r++) {
        for (let c = 0; c + w <= 4; c++) {
          const next = settle(start, id, { r, c }, span(id), 4, true);
          sound(next, 4);
          expect(next[id]!.c).toBe(c);
          expect(Object.keys(next).sort()).toEqual([...START].sort());
        }
      }
    }
  });

  it('auch nach vielen zufälligen Schritten und Größen stimmt alles', () => {
    let seed = 7;
    const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    for (const columns of [3, 4, 5, 6, 8]) {
      const ids = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i'];
      const sizes: Record<string, Span> = Object.fromEntries(ids.map((id) => [id, [1, 1] as const]));
      let boxes = placed(ids, undefined, (id) => sizes[id]!, columns);
      for (let i = 0; i < 300; i++) {
        const id = ids[random(ids.length)]!;
        if (random(3) === 0) {
          sizes[id] = ([[1, 1], [2, 2], [Math.min(4, columns), 2], [columns, 1], [Math.min(4, columns), 4]] as const)[random(5)]!;
          boxes = settle(boxes, id, boxes[id]!, sizes[id]!, columns, false);
        } else boxes = settle(boxes, id, { r: random(rowsOf(boxes) + 1), c: random(columns) }, sizes[id]!, columns, true);
        sound(boxes, columns);
        // Was gespeichert wird, kommt beim nächsten Öffnen genauso zurück
        expect(samePlaces(placed(ids, spotsOf(boxes), (x) => sizes[x]!, columns), boxes)).toBe(true);
      }
    }
  });

  it('ein Symbol auf ein anderes: Die beiden tauschen', () => {
    const next = settle(start, 'e', start.a!, [1, 1], 4, true);
    expect(next.e).toEqual(start.a);
    expect(next.a).toEqual(start.e);
  });

  it('breite Widgets untereinander (iPad, 6 Spalten): größer schiebt alles darunter tiefer, eine Höhe weiter gezogen tauscht', () => {
    const wide = placed(['x', 'y', 'z'], undefined, () => [4, 2], 6);
    expect(spotsOf(settle(wide, 'x', wide.x!, [4, 4], 6, false))).toEqual({ x: [0, 0], y: [4, 0], z: [6, 0] });
    expect(spotsOf(settle(wide, 'x', { r: 1, c: 0 }, [4, 2], 6, true))).toEqual(spotsOf(wide));
    expect(spotsOf(settle(wide, 'x', { r: 2, c: 0 }, [4, 2], 6, true))).toEqual({ y: [0, 0], x: [2, 0], z: [4, 0] });
    expect(spotsOf(settle(wide, 'z', { r: 2, c: 0 }, [4, 2], 6, true))).toEqual({ x: [0, 0], z: [2, 0], y: [4, 0] });
  });

  it('Knöpfe: „Hoch“ und „Runter“ führen auch an breiten und hohen Elementen vorbei bis ganz nach oben und unten', () => {
    for (const id of START) {
      for (const dy of [-1, 1]) {
        let boxes: Boxes = start;
        let steps = 0;
        for (let next = stepped(boxes, id, 0, dy, 4); next && steps < 50; next = stepped(boxes, id, 0, dy, 4)) {
          boxes = next;
          steps++;
        }
        expect(steps).toBeLessThan(50);
        expect(dy < 0 ? boxes[id]!.r : rowsOf(boxes) - boxes[id]!.r - boxes[id]!.h).toBe(0);
      }
    }
    const under = placed(['wide', 'a'], undefined, span, 4);
    expect(spotsOf(stepped(under, 'a', 0, -1, 4)!)).toEqual({ a: [0, 0], wide: [1, 0] });
  });

  it('unter der letzten Reihe entsteht eine neue; leere Reihen verschwinden', () => {
    expect(settle(start, 'a', { r: 4, c: 3 }, [1, 1], 4, true).a).toMatchObject({ r: 4, c: 3 });
    const two = placed(['a', 'b'], { a: [0, 0], b: [7, 2] }, span, 4);
    expect(spotsOf(two)).toEqual({ a: [0, 0], b: [1, 2] });
  });

  it('Neues kommt ans Ende, ohne etwas zu verschieben', () => {
    const next = placed([...START, 'neu', 'big'], spotsOf(start), span, 4);
    expect(spotsOf(next)).toMatchObject({ ...spotsOf(start), neu: [3, 2], big: [4, 0] });
  });

  it('auf einem anderen Gerät größer geworden: das dahinter weicht aus, nichts geht verloren', () => {
    const next = placed(START, spotsOf(start), (id) => (id === 'cal' ? [4, 2] : span(id)), 4);
    sound(next, 4);
    expect(next.cal).toMatchObject({ r: 1, c: 0 });
    expect(Object.keys(next)).toHaveLength(START.length);
  });

  it('der nächste Platz gewinnt, auch am Rand und unter allem', () => {
    const metrics = { x: [0, 100, 200, 300], y: [0, 60, 160, 260] };
    expect(nearestSpot({ x: 149, y: 111 }, [1, 1], metrics)).toEqual({ r: 2, c: 1 });
    expect(nearestSpot({ x: 390, y: 900 }, [2, 2], metrics)).toEqual({ r: 3, c: 2 });
    expect(nearestSpot({ x: -80, y: -50 }, [4, 1], metrics)).toEqual({ r: 0, c: 0 });
  });
});

it('was gerade fehlt (als Gast, auf diesem Gerät abgeschaltet), behält seinen Platz', () => {
  expect(withSpots({ 4: { a: [0, 0], fehlt: [1, 1] } }, 4, { a: { r: 0, c: 2, w: 1, h: 1 } })).toEqual({ 4: { a: [0, 2], fehlt: [1, 1] } });
});

it('Hinzugefügtes kommt auch bei anderen Spaltenzahlen ans Ende', () => {
  const boxes = { a: { r: 0, c: 0, w: 1, h: 1 }, neu: { r: 1, c: 0, w: 1, h: 1 } };
  const all = { 4: { a: [0, 0] }, 6: { a: [2, 1], neu: [0, 0] } } as const;
  expect(withSpots(all, 4, boxes)).toEqual({ 4: { a: [0, 0], neu: [1, 0] }, 6: all[6] });
  expect(withSpots(all, 4, boxes, 'neu')).toEqual({ 4: { a: [0, 0], neu: [1, 0] }, 6: { a: [2, 1] } });
});
