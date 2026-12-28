import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { t } from '@/shared/i18n';
import { animate } from '@/shared/lib/motion';
import { moveKey } from '@/shared/ui/sortable';
import { useHoldDrag } from '@/shared/ui/useHoldDrag';

type Options = {
  /** gespeicherte Reihenfolge der sichtbaren IDs */
  saved: string[];
  editing: boolean;
  /** langes Drücken, auch neben die Symbole, wenn es eine `zone` gibt */
  onEdit: () => void;
  /** Handy: Langes Drücken auf ein Symbol öffnet erst ein Menü, bearbeitet wird, sobald sich der Finger bewegt */
  onMenu?: (id: string) => void;
  zone?: () => HTMLElement | null;
  /** Auf der Seite ist gerade etwas anderes offen: langes Drücken tut nichts */
  blocked?: boolean;
  onSave: (ids: string[]) => void;
  nameOf: (id: string) => string;
  scroller?: RefObject<HTMLElement | null>;
};

/**
 * Anordnen wie auf einem Handy-Homescreen: Symbole auf Handy und iPad, Seitenleiste und Kacheln am PC (docs/DESIGN.md §4). `grid` enthält je ID ein
 * Element mit `data-area` und `style={{ order: ids.indexOf(id) }}`, gezeichnet in der Reihenfolge `dom`.
 */
export function useArrange({ saved, editing, onEdit, onMenu, zone, blocked = false, onSave, nameOf, scroller }: Options) {
  // Die neue Reihenfolge gilt sofort; sobald die gespeicherte zurückkommt, gilt diese
  const savedKey = saved.join();
  const [moved, setMoved] = useState<{ from: string; ids: string[] } | null>(null);
  if (moved && moved.from !== savedKey) setMoved(null);
  const ids = moved?.from === savedKey ? moved.ids : saved;
  /** beim Ziehen immer der letzte Stand, auch wenn noch nicht gezeichnet wurde */
  const live = useRef(ids);
  useEffect(() => {
    live.current = ids;
  });
  /** Reihenfolge im Dokument: beim Ziehen eingefroren, sichtbar ordnet dann nur CSS um. Ein umgehängtes Element verlöre der Finger. */
  const [frozen, setFrozen] = useState<string[] | null>(null);
  const dom = frozen && frozen.length === ids.length && frozen.every((id) => ids.includes(id)) ? frozen : ids;

  const [chosen, setSelected] = useState<string | null>(null);
  if (chosen && (!editing || !ids.includes(chosen))) setSelected(null);
  const [said, setSaid] = useState('');
  if (said && !editing) setSaid('');

  const save = (next: string[]) => {
    if (next.join() !== savedKey) onSave(next);
  };

  const grid = useRef<HTMLUListElement>(null);
  const { dragged, held, ghost } = useHoldDrag({
    grid,
    editing,
    scroller,
    onLongPress: (id) => {
      if (blocked) return false;
      if (onMenu) onMenu(id);
      else onEdit();
      return true;
    },
    onLift: onMenu && onEdit,
    zone,
    onBlank: () => blocked || onEdit(),
    onMove: (id, over) => {
      setFrozen((f) => f ?? ids);
      live.current = moveKey(live.current, id, over);
      setMoved({ from: savedKey, ids: live.current });
    },
    onDrop: () => {
      setFrozen(null);
      setSelected(null);
      save(live.current);
    },
    onCancel: () => {
      setFrozen(null);
      setMoved(null);
    },
  });

  /** ohne Ziehen: das Gewählte einen Platz vor oder zurück */
  const step = (by: -1 | 1) => {
    const at = chosen ? ids.indexOf(chosen) : -1;
    const over = ids[at + by];
    if (!chosen || !over) return;
    const next = moveKey(ids, chosen, over);
    setMoved({ from: savedKey, ids: next });
    save(next);
    setSaid(t('home.icons.moved', { name: nameOf(chosen), place: at + by + 1, count: ids.length }));
  };

  return {
    grid,
    ids,
    dom,
    dragged,
    held,
    ghost,
    selected: chosen,
    /** nochmals gewählt = abgewählt */
    toggle: (id: string) => setSelected((now) => (now === id ? null : id)),
    deselect: () => setSelected(null),
    step,
    said,
    say: setSaid,
  };
}

export type Arrange = ReturnType<typeof useArrange>;

/** „Fertig“ geht auch mit einem Tipp ins Leere und mit Esc */
export function useLeave(active: boolean, leave: () => void, zone: () => Element | null): void {
  const where = useRef(zone);
  useEffect(() => {
    if (!active) return;
    const click = (event: MouseEvent) => {
      const target = event.target as Element;
      if (where.current()?.contains(target) && !target.closest('a, button, input, label, [data-no-drag]')) leave();
    };
    const key = (event: KeyboardEvent) => event.key === 'Escape' && !event.defaultPrevented && leave();
    document.addEventListener('click', click);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('click', click);
      document.removeEventListener('keydown', key);
    };
  }, [active, leave]);
}

/** Fokus beim Bearbeiten: auf „Fertig“ (beim langen Drücken bleibt er, wo er ist), danach zurück auf `back`, falls sein Element weg ist */
export function useEditFocus(editing: boolean, held: boolean, done: RefObject<HTMLElement | null>, back: () => HTMLElement | null | undefined): void {
  const was = useRef(editing);
  const target = useRef(back);
  useEffect(() => {
    if (was.current === editing) return;
    was.current = editing;
    if (editing && !held) done.current?.focus({ preventScroll: true });
    else if (!editing && document.activeElement === document.body) target.current()?.focus({ preventScroll: true });
  }, [editing, held, done]);
}

/**
 * Lässt den Inhalt (erstes Kind) der Felder an seinen neuen Platz gleiten, wenn sich `key` ändert. Die Felder selbst stehen sofort richtig, danach
 * richtet sich das Ziehen (`cellAt` in useHoldDrag.ts).
 */
export function useGlide(grid: RefObject<HTMLElement | null>, key: string): void {
  const last = useRef<{ key: string; width: number; at: Map<string, { x: number; y: number }> } | null>(null);
  useLayoutEffect(() => {
    const root = grid.current;
    if (!root) return;
    const at = new Map<string, { x: number; y: number }>();
    const before = last.current;
    for (const cell of root.querySelectorAll<HTMLElement>('[data-area]')) {
      const id = cell.dataset.area!;
      const now = { x: cell.offsetLeft, y: cell.offsetTop };
      at.set(id, now);
      const was = before && before.key !== key && before.width === root.offsetWidth ? before.at.get(id) : undefined;
      if (was && (was.x !== now.x || was.y !== now.y) && cell.firstElementChild) {
        animate(cell.firstElementChild, [{ transform: `translate(${was.x - now.x}px, ${was.y - now.y}px)` }, { transform: 'none' }]);
      }
    }
    last.current = { key, width: root.offsetWidth, at };
  });
}
