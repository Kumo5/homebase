/** Rechnet aus, was sich in einer Liste bewegt (reine Rechnung, damit sie sich testen lässt). Zeichnen: list-motion.tsx */
export type Box<T> = {
  id: T;
  /** gleicher Schlüssel an anderer Stelle = derselbe Eintrag (z. B. von „offen“ nach „Im Wagen“) */
  key?: string;
  /** Schlüssel des Eintrags, aus dem dieser entstanden ist (erledigte Aufgabe) */
  from?: string;
  /** nächstes beobachtetes Element darum herum; bewegt sich das, fährt dieses hier mit */
  parent: T | null;
  /** Karte, deren Rand mitwächst */
  card?: boolean;
  top: number;
  height: number;
};

export type Move<T> = {
  id: T;
  /** Startversatz gegenüber dem neuen Platz (ohne das, was schon das Element darum herum fährt) */
  from: number;
  /** Endversatz; nur ungleich 0, wenn der neue Platz außerhalb des Bildschirms liegt: dann blendet es am Rand aus */
  to: number;
  /** ist aus einer anderen Gruppe hierher gewandert */
  flown: boolean;
  /** das Element, das es vorher war (nur beim Wandern) */
  source?: T;
};

export type Plan<T> = {
  moves: Move<T>[];
  /** neu dazugekommen: einblenden */
  fresh: T[];
  /** weggefallen: am alten Platz ausblenden */
  gone: Box<T>[];
  /** Karten, die höher (+) oder niedriger (−) geworden sind */
  resized: { id: T; by: number }[];
};

export function planMotion<T>(before: readonly Box<T>[], after: readonly Box<T>[], view: { top: number; bottom: number }): Plan<T> {
  const oldById = new Map(before.map((b) => [b.id, b]));
  const stays = new Set(after.map((b) => b.id));
  const left = before.filter((b) => !stays.has(b.id));
  const leftByKey = new Map<string, Box<T>>();
  // Auch rückwärts: Eine wieder geöffnete Aufgabe kommt aus ihrem erledigten Eintrag
  for (const b of left) if (b.from) leftByKey.set(b.from, b);
  for (const b of left) if (b.key) leftByKey.set(b.key, b);
  const seen = (top: number, bottom: number) => top < view.bottom && bottom > view.top;

  const plan: Plan<T> = { moves: [], fresh: [], gone: [], resized: [] };
  const shift = new Map<T, number>();
  const isFresh = new Set<T>();
  const taken = new Set<T>();

  for (const box of after) {
    const carried = box.parent === null ? 0 : (shift.get(box.parent) ?? 0);
    let old = oldById.get(box.id);
    let flown = false;
    if (!old) {
      const source = leftByKey.get(box.key ?? '') ?? leftByKey.get(box.from ?? '');
      if (source && !taken.has(source.id)) {
        old = source;
        flown = true;
        taken.add(source.id);
      }
    }
    if (!old) {
      shift.set(box.id, carried);
      isFresh.add(box.id);
      const inFresh = box.parent !== null && isFresh.has(box.parent);
      if (!inFresh && seen(box.top, box.top + box.height)) plan.fresh.push(box.id);
      continue;
    }
    const by = old.top - box.top;
    shift.set(box.id, by);
    // Nur bewegen, was auf dem Weg zu sehen ist: Bei langen Listen bleibt der große Rest unberührt
    const visible = seen(Math.min(old.top, box.top), Math.max(old.top + old.height, box.top + box.height));
    if (!visible) continue;
    if (Math.abs(by - carried) >= 0.5) {
      const below = box.top >= view.bottom;
      const above = box.top + box.height <= view.top;
      const to = flown && below ? view.bottom - box.top : flown && above ? view.top - box.height - box.top : 0;
      plan.moves.push({ id: box.id, from: by - carried, to, flown, ...(flown ? { source: old.id } : {}) });
    }
    if (box.card && !flown && Math.abs(box.height - old.height) >= 1) plan.resized.push({ id: box.id, by: box.height - old.height });
  }

  const goneIds = new Set(left.filter((b) => !taken.has(b.id)).map((b) => b.id));
  plan.gone = left.filter(
    (b) => goneIds.has(b.id) && !(b.parent !== null && goneIds.has(b.parent)) && seen(b.top, b.top + b.height),
  );
  return plan;
}
