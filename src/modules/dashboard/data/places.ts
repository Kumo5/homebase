/**
 * Feste Plätze auf der Startseite (docs/VISION.md 6.11): Jedes Element bleibt, wo man es ablegt, Lücken bleiben. Reine Rechnung in Feldern, dieselbe
 * für Handy, iPad und PC. Reihe und Spalte zählen ab 0.
 */
export type Box = { r: number; c: number; w: number; h: number };
export type Boxes = Readonly<Record<string, Box>>;
/** gespeichert wird je Element nur [Reihe, Spalte], Breite und Höhe folgen aus seiner Größe */
export type Spots = Readonly<Record<string, readonly [number, number]>>;
export type Span = readonly [w: number, h: number];

export const hit = (a: Box, b: Box) => a.r < b.r + b.h && b.r < a.r + a.h && a.c < b.c + b.w && b.c < a.c + a.w;
export const rowsOf = (boxes: Boxes) => Math.max(0, ...Object.values(boxes).map((b) => b.r + b.h));
export const spotsOf = (boxes: Boxes): Spots => Object.fromEntries(Object.entries(boxes).map(([id, b]) => [id, [b.r, b.c]]));
/** Speichert die Plätze dieser Spaltenzahl. Was gerade fehlt (als Gast, hier abgeschaltet), behält seinen. `added`: gerade hinzugefügt, kommt auch bei anderen Spaltenzahlen ans Ende statt auf einen früheren Platz */
export function withSpots(all: Readonly<Record<string, Spots>>, columns: number, boxes: Boxes, added?: string): Record<string, Record<string, [number, number]>> {
  const others = Object.entries(all).map(([n, own]) => [n, Object.fromEntries(Object.entries(own).filter(([id]) => id !== added))]);
  return { ...Object.fromEntries(others), [columns]: { ...all[columns], ...spotsOf(boxes) } as Record<string, [number, number]> };
}
export const samePlaces = (a: Boxes, b: Boxes) => Object.keys(a).length === Object.keys(b).length && Object.entries(a).every(([id, x]) => b[id]?.r === x.r && b[id].c === x.c);

/** Leserichtung: von oben nach unten, in der Reihe von links nach rechts */
export const reading = (boxes: Boxes): string[] => Object.keys(boxes).sort((a, b) => boxes[a]!.r - boxes[b]!.r || boxes[a]!.c - boxes[b]!.c);

const isFree = (boxes: Boxes, box: Box) => !Object.values(boxes).some((b) => hit(b, box));

/** erste freie Stelle ab Reihe `from` */
function firstFree(boxes: Boxes, [w, h]: Span, columns: number, from = 0): Box {
  for (let r = from; ; r++) for (let c = 0; c + w <= columns; c++) if (isFree(boxes, { r, c, w, h })) return { r, c, w, h };
}

/** Freie Stelle, die am nächsten an der alten liegt. `prefer`: Diese Fläche wird gerade leer, dorthin am liebsten */
function nearestFree(boxes: Boxes, was: Box, columns: number, prefer?: Box): Box {
  let best = { box: was, cost: Infinity };
  for (let r = 0; r <= rowsOf(boxes); r++) {
    for (let c = 0; c + was.w <= columns; c++) {
      const box = { ...was, r, c };
      const cost = Math.abs(r - was.r) * 1.2 + Math.abs(c - was.c) + (r < was.r ? 0.1 : 0) - (prefer && hit(prefer, box) ? 4 : 0);
      if (cost < best.cost && isFree(boxes, box)) best = { box, cost };
    }
  }
  return best.box;
}

/** Ganz leere Reihen verschwinden */
function collapse(boxes: Boxes): Boxes {
  const used = new Set(Object.values(boxes).flatMap((b) => Array.from({ length: b.h }, (_, i) => b.r + i)));
  const rows = [...used].sort((a, b) => a - b);
  return Object.fromEntries(Object.entries(boxes).map(([id, b]) => [id, { ...b, r: rows.indexOf(b.r) }]));
}

/**
 * Was gerade gilt. Ohne gespeicherte Plätze rückt alles in der Reihenfolge `ids` an die erste passende Stelle, wie vor den festen Plätzen. Sonst steht
 * jedes auf seinem Platz; ragt es inzwischen in ein anderes hinein (Größe auf einem anderen Gerät geändert), weicht das hintere aus. Neues kommt ans Ende.
 */
export function placed(ids: readonly string[], spots: Spots | undefined, spanOf: (id: string) => Span, columns: number): Boxes {
  const out: Record<string, Box> = {};
  if (!spots) {
    for (const id of ids) out[id] = firstFree(out, spanOf(id), columns);
    return out;
  }
  const wanted: Record<string, Box> = {};
  for (const id of ids) {
    const [w, h] = spanOf(id);
    const spot = spots[id];
    if (spot) wanted[id] = { r: spot[0], c: Math.min(spot[1], columns - w), w, h };
  }
  for (const id of reading(wanted)) out[id] = isFree(out, wanted[id]!) ? wanted[id]! : nearestFree(out, wanted[id]!, columns);
  const last = Math.max(0, rowsOf(out) - 1);
  for (const id of ids) if (!out[id]) out[id] = firstFree(out, spanOf(id), columns, last);
  return collapse(out);
}

/**
 * Das Element kommt genau auf diesen Platz. Nur was dort im Weg ist, weicht an die nächste freie Stelle aus.
 * `moved`: verschoben, nicht in der Größe geändert. Dann rücken die Ausweichenden am liebsten auf den Platz, der gerade leer wird.
 */
export function settle(base: Boxes, id: string, spot: { r: number; c: number }, [w, h]: Span, columns: number, moved: boolean): Boxes {
  const others = Object.fromEntries(Object.entries(base).filter(([k]) => k !== id).map(([k, b]) => [k, { ...b }]));
  const me: Box = { r: Math.max(0, spot.r), c: Math.min(Math.max(0, spot.c), columns - w), w, h };
  const all = Object.values(others);
  // Was zu breit ist, um daneben zu stehen, bleibt in der Reihenfolge: Beim Verschieben zählt, ob die vordere Kante über seine Mitte hinaus ist
  const inWay = () => all.filter((b) => b.w + w > columns && hit(b, me)).sort((a, b) => a.r - b.r);
  const over = moved && inWay().find((b) => b.r <= me.r);
  if (over) {
    const middle = over.r + over.h / 2;
    me.r = (base[id]!.r < over.r ? me.r + h > middle : me.r >= middle) ? over.r + over.h : over.r;
  }
  const from = inWay()[0]?.r;
  // Es rückt samt allem darunter tiefer
  if (from !== undefined) for (const b of all) if (b.r >= from) b.r += me.r + h - from;
  const out: Record<string, Box> = { [id]: me };
  const away: string[] = [];
  for (const k of reading(others)) {
    if (hit(others[k]!, me)) away.push(k);
    else out[k] = others[k]!;
  }
  for (const k of away) out[k] = nearestFree(out, others[k]!, columns, moved ? base[id] : undefined);
  return collapse(out);
}

/** Ohne Ziehen in eine Richtung: der nächste Platz, an dem sich etwas ändert, auch über Hohes hinweg. null = dort geht es nicht weiter */
export function stepped(boxes: Boxes, id: string, dx: number, dy: number, columns: number): Boxes | null {
  const { r, c, w, h } = boxes[id]!;
  for (let i = 1; ; i++) {
    const to = { r: r + dy * i, c: c + dx * i };
    if (to.r < 0 || to.r > rowsOf(boxes) || to.c < 0 || to.c + w > columns) return null;
    const next = settle(boxes, id, to, [w, h], columns, true);
    if (!samePlaces(next, boxes)) return next;
  }
}

/** Kanten der Felder in px, gemessen am Raster */
export type Metrics = { x: readonly number[]; y: readonly number[] };

/** Der Platz, der am nächsten an der linken oberen Ecke des gezogenen Elements liegt. Unter der letzten Reihe ist immer noch einer */
export function nearestSpot(at: { x: number; y: number }, [w]: Span, { x, y }: Metrics): { r: number; c: number } {
  const closest = (edges: readonly number[], value: number) => edges.reduce((best, edge, i) => (Math.abs(edge - value) < Math.abs(edges[best]! - value) ? i : best), 0);
  return { r: closest(y, at.y), c: closest(x.slice(0, x.length - w + 1), at.x) };
}
