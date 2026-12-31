import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { t } from '@/shared/i18n';
import { animate } from '@/shared/lib/motion';
import { useGlide } from '@/shared/ui/useArrange';
import { useHoldDrag, type Point } from '@/shared/ui/useHoldDrag';
import { nearestSpot, placed, reading, samePlaces, settle, stepped, type Box, type Boxes, type Metrics, type Span, type Spots } from '../data/places';
import { snapSize, type Grip } from '../data/resize';

type Options<S extends string> = {
  /** sichtbare Elemente in der gespeicherten Reihenfolge */
  ids: string[];
  /** feste Plätze für diese Spaltenzahl; fehlen sie, ergibt sich alles aus der Reihenfolge */
  spots: Spots | undefined;
  columns: number;
  sizeOf: (id: string) => S;
  sizesOf: (id: string) => readonly S[];
  spanOf: (size: S, id: string) => Span;
  /** Höhe einer Reihe samt Abstand in px, so weit zieht man für eine Stufe */
  rowPx: () => number;
  editing: boolean;
  onEdit: () => void;
  /** Handy und iPad: Langes Drücken öffnet erst ein Menü, bearbeitet wird, sobald sich der Finger bewegt */
  onMenu?: (id: string) => void;
  zone?: () => HTMLElement | null;
  /** Auf der Seite ist gerade etwas anderes offen: langes Drücken tut nichts */
  blocked?: boolean;
  onSave: (boxes: Boxes, size?: { id: string; size: S }) => void;
  nameOf: (id: string) => string;
  sizeName: (size: S) => string;
};

type Draft<S> = { key: string; boxes: Boxes; size?: { id: string; size: S } };
/** Stand beim Anfassen; danach wird immer von hier aus gerechnet, Zwischenstände hinterlassen keine Spuren */
type Start<S> = { key: string; boxes: Boxes; box: Box; size: S; metrics: Metrics; flip: boolean; last: string };

/** Kanten der Spalten und Reihen, dazu die einer neuen Reihe darunter */
function measure(root: HTMLElement): Metrics {
  const style = getComputedStyle(root);
  const edges = (tracks: string, gap: string) => {
    const out = [0];
    for (const size of tracks.split(' ')) out.push(out.at(-1)! + (parseFloat(size) || 0) + (parseFloat(gap) || 0));
    return out;
  };
  return { x: edges(style.gridTemplateColumns, style.columnGap).slice(0, -1), y: edges(style.gridTemplateRows, style.rowGap) };
}

/**
 * Anordnen mit festen Plätzen, für Handy, iPad und PC dieselbe Bedienung (docs/VISION.md 6.11). `grid` enthält je ID ein Element mit `data-area` an seinem
 * Platz aus `boxes`; dessen erstes Kind folgt beim Ziehen dem Finger, das Element selbst zeigt derweil als Rahmen, wohin es kommt.
 */
export function usePlaces<S extends string>(options: Options<S>) {
  const { ids, spots, columns, sizeOf, sizesOf, spanOf, rowPx, editing, onEdit, onMenu, zone, blocked = false, onSave, nameOf, sizeName } = options;
  const key = JSON.stringify([columns, spots, ids.map((id) => [id, sizeOf(id)])]);
  // `key` enthält alles, was die Rechnung braucht
  const saved = useMemo(() => placed(ids, spots, (id) => spanOf(sizeOf(id), id), columns), [key]);
  // Das Neue gilt sofort; sobald das Gespeicherte zurückkommt, gilt dieses
  const [draft, setDraft] = useState<Draft<S> | null>(null);
  if (draft && draft.key !== key) setDraft(null);
  const now = draft?.key === key ? draft : null;
  const boxes = now?.boxes ?? saved;
  const size = (id: string) => (now?.size?.id === id ? now.size.size : sizeOf(id));

  const [frozen, setFrozen] = useState<string[] | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  if (chosen && (!editing || !boxes[chosen])) setChosen(null);
  const [said, setSaid] = useState('');
  if (said && !editing) setSaid('');

  const grid = useRef<HTMLUListElement>(null);
  const start = useRef<Start<S> | null>(null);
  /** beim Ziehen immer der letzte Stand, auch wenn noch nicht gezeichnet wurde */
  const live = useRef<Draft<S> | null>(null);
  /** wohin die linke obere Ecke des Gezogenen gehört */
  const finger = useRef<{ id: string; at: Point } | null>(null);

  const cellOf = (id: string) => grid.current?.querySelector<HTMLElement>(`[data-area="${id}"]`);
  /** Das Gezogene liegt unter dem Finger, egal wohin sein Platz inzwischen gerückt ist */
  const follow = () => {
    const cell = finger.current && cellOf(finger.current.id);
    const body = cell?.firstElementChild as HTMLElement | null | undefined;
    if (!finger.current || !cell || !body) return null;
    const by = `translate(${finger.current.at.x - cell.offsetLeft}px, ${finger.current.at.y - cell.offsetTop}px)`;
    body.style.transform = by;
    return { body, by };
  };
  const letGo = (glide: boolean) => {
    const held = follow();
    finger.current = null;
    start.current = null;
    setFrozen(null);
    if (!held) return;
    held.body.style.transform = '';
    if (glide) animate(held.body, [{ transform: held.by }, { transform: 'none' }]);
  };

  const { dragged, pulled, held } = useHoldDrag({
    grid,
    editing,
    onLongPress: (id) => {
      if (blocked) return false;
      if (onMenu) onMenu(id);
      else onEdit();
      return true;
    },
    onLift: onMenu && onEdit,
    zone,
    onBlank: () => blocked || onEdit(),
    onPoint: ({ id, grip, from, now: at }) => {
      const root = grid.current;
      if (!root || !boxes[id]) return;
      if (!start.current) {
        const box = boxes[id];
        start.current = { key, boxes, box, size: size(id), metrics: measure(root), flip: isFlipped(box, columns), last: '' };
        live.current = null;
        // Reihenfolge im Dokument: beim Ziehen eingefroren. Ein umgehängtes Element verlöre der Finger.
        setFrozen(reading(boxes));
      }
      const s = start.current;
      const span = spanOf(s.size, id);
      if (grip) {
        const column = s.metrics.x[1] ?? root.offsetWidth;
        let w = s.box.w + ((at.x - from.x) * (s.flip ? -1 : 1)) / column;
        let h = s.box.h + (at.y - from.y) / rowPx();
        // Ein Symbol wächst in beide Richtungen, auch wenn man nur in eine zieht
        if (grip === 'c' && s.box.w === 1 && s.box.h === 1) w = h = Math.max(w, h);
        const next = snapSize(sizesOf(id), s.size, (x) => spanOf(x, id), [w, h], grip as Grip);
        if (next === (s.last || s.size)) return;
        s.last = next;
        const [nw] = spanOf(next, id);
        live.current = {
          key: s.key,
          boxes: next === s.size ? s.boxes : settle(s.boxes, id, { r: s.box.r, c: s.flip ? s.box.c + s.box.w - nw : s.box.c }, spanOf(next, id), columns, false),
          size: { id, size: next },
        };
      } else {
        finger.current = { id, at: { x: s.metrics.x[s.box.c]! + at.x - from.x, y: s.metrics.y[s.box.r]! + at.y - from.y } };
        follow();
        const spot = nearestSpot(finger.current.at, span, s.metrics);
        const place = `${spot.r},${spot.c}`;
        if (place === s.last) return;
        s.last = place;
        live.current = { key: s.key, boxes: settle(s.boxes, id, spot, span, columns, true) };
      }
      setDraft(live.current);
    },
    onDrop: () => {
      const id = finger.current?.id ?? live.current?.size?.id;
      const s = start.current;
      letGo(true);
      const next = live.current;
      if (id) setChosen(id);
      if (!next || !s) return;
      // Kam inzwischen eine Anordnung von einem anderen Gerät, gilt die; der Zug überschreibt sie nicht
      if (s.key !== key || samePlaces(next.boxes, s.boxes) && (!next.size || next.size.size === s.size)) setDraft(null);
      else onSave(next.boxes, next.size);
    },
    onCancel: () => {
      letGo(false);
      setDraft(null);
    },
  });
  useLayoutEffect(() => {
    if (dragged) follow();
  });
  // Verschwindet das Raster mitten im Ziehen, gilt der Zug nicht
  useEffect(() => () => void (finger.current = start.current = null), []);
  useGlide(grid, `${columns} ${JSON.stringify(boxes)}`, dragged);

  const commit = (next: Boxes, sized?: { id: string; size: S }) => {
    setDraft({ key, boxes: next, size: sized });
    onSave(next, sized);
  };
  const toward = (dx: number, dy: number) => (chosen && boxes[chosen] ? stepped(boxes, chosen, dx, dy, columns) : null);

  return {
    grid,
    boxes,
    dom: frozen && frozen.length === ids.length && frozen.every((id) => boxes[id]) ? frozen : reading(boxes),
    sizeOf: size,
    dragged,
    pulled,
    held,
    selected: chosen,
    /** nochmals gewählt = abgewählt */
    toggle: (id: string) => setChosen((was) => (was === id ? null : id)),
    deselect: () => setChosen(null),
    /** ohne Ziehen: das Gewählte ein Feld weiter; `canStep` = dort ändert sich etwas */
    canStep: (dx: number, dy: number) => toward(dx, dy) !== null,
    step: (dx: number, dy: number) => {
      const next = toward(dx, dy);
      if (!next) return;
      commit(next);
      setSaid(t('home.spot.moved', { name: nameOf(chosen!), row: next[chosen!]!.r + 1, column: next[chosen!]!.c + 1 }));
    },
    resize: (id: string, to: S) => {
      const box = boxes[id];
      if (!box || to === size(id)) return;
      commit(settle(boxes, id, box, spanOf(to, id), columns, false), { id, size: to });
      setSaid(t('home.size.changed', { name: nameOf(id), size: sizeName(to) }));
    },
    said,
  };
}

export type Places = Pick<ReturnType<typeof usePlaces>, 'canStep' | 'step'>;

/** Steht es ganz rechts, sitzen die Griffe links, dort ist Platz */
export const isFlipped = (box: Box, columns: number) => box.c > 0 && box.c + box.w === columns;
