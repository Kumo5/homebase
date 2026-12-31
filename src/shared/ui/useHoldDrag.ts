import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { calm } from '@/shared/lib/motion';

/** So lange ruhig halten, bis Bearbeiten oder Menü beginnen; danach zieht derselbe Finger weiter */
const LONG_PRESS_MS = 450;
/** Im Bearbeiten-Modus: kurz halten, damit Wischen weiter scrollt. Mit der Maus sofort. */
const PICK_UP_MS = 180;
/** Bewegt sich der Finger vorher weiter, ist es Scrollen */
const SCROLL_PX = 10;
const LIFT_PX = 6;
/** So nah am Rand rollt es beim Ziehen weiter */
const EDGE_PX = 72;
const EDGE_STEP = 9;

/** Punkt, gemessen ab der linken oberen Ecke des Rasters: rollt also mit */
export type Point = { x: number; y: number };
type Press = { id: string; /** am Griff angefasst: die Größe ändert sich, nicht der Platz */ grip: string | null; cell: HTMLElement; pointer: number; x: number; y: number; ready: boolean; long: boolean; lifted: boolean; from: Point; last: Point; timer: number };

type Options = {
  /** enthält die Symbole, Kacheln oder Zeilen, jede mit `data-area="<id>"`; Knöpfe darin mit `data-no-drag`, Griffe für die Größe mit `data-grip` */
  grid: RefObject<HTMLElement | null>;
  editing: boolean;
  /** rollt beim Ziehen mit; sonst die Seite */
  scroller?: RefObject<HTMLElement | null>;
  /** false = geht gerade nicht, dann wird auch nicht gezogen */
  onLongPress: (id: string) => boolean;
  /** Der Finger bewegt sich nach dem langen Drücken: Jetzt wird verschoben */
  onLift?: () => void;
  /** Langes Drücken neben die Symbole, irgendwo in `zone` */
  onBlank?: () => void;
  zone?: () => HTMLElement | null;
  /** Der Finger ist in ein anderes Feld gekommen (Zeilen der Seitenleiste) */
  onMove?: (id: string, over: string) => void;
  /** Jede Bewegung, für freie Plätze und Griffe (Startseite) */
  onPoint?: (press: { id: string; grip: string | null; from: Point; now: Point }) => void;
  onDrop: () => void;
  /** vom System unterbrochen (Anruf, Systemgeste): nichts speichern */
  onCancel: () => void;
};

/** Kurz spürbar, wo das Gerät es kann (iPhone und iPad können es nicht) */
const buzz = () => void (calm() || navigator.vibrate?.(10));

/**
 * Symbole wie auf einem Handy-Homescreen: lange drücken startet das Bearbeiten, ziehen verschiebt. Kurzes Antippen und Scrollen bleiben,
 * wie sie sind. `ghost` gehört an das Abbild unter dem Finger, `dragged` ist das gezogene Symbol.
 */
export function useHoldDrag({ grid, ...options }: Options): {
  dragged: string | null;
  /** An diesem Element wird gerade die Größe gezogen */
  pulled: string | null;
  /** Der Finger, der das Bearbeiten begonnen hat, liegt noch auf */
  held: boolean;
  ghost: RefObject<HTMLDivElement | null>;
} {
  const latest = useRef(options);
  useEffect(() => {
    latest.current = options;
  });
  const [dragged, setDragged] = useState<string | null>(null);
  const [pulled, setPulled] = useState<string | null>(null);
  const [held, setHeld] = useState(false);
  const ghost = useRef<HTMLDivElement>(null);
  const point = useRef({ x: 0, y: 0 });
  const stop = useRef<(() => void) | null>(null);

  const place = () => {
    if (!ghost.current) return;
    ghost.current.style.left = `${point.current.x}px`;
    ghost.current.style.top = `${point.current.y}px`;
  };
  useLayoutEffect(() => {
    if (dragged) place();
  }, [dragged]);

  useEffect(() => {
    const root = grid.current;
    if (!root) return;
    let press: Press | null = null;
    let swallow = 0;
    /** abgebrochen, aber Finger oder Maustaste liegen noch auf */
    let aborted: number | null = null;
    let rolling = 0;

    /** Feld an dieser Stelle. Gerechnet mit den Feldern selbst: Ihr Inhalt gleitet noch, wenn sie schon am neuen Platz stehen */
    const cellAt = ({ x, y }: { x: number; y: number }) =>
      [...root.querySelectorAll<HTMLElement>('[data-area]')].find((cell) => {
        const box = cell.getBoundingClientRect();
        return x >= box.left && x < box.right && y >= box.top && y < box.bottom;
      })?.dataset.area;

    const end = (cancelled = false) => {
      const p = press;
      press = null;
      if (!p) return;
      window.clearTimeout(p.timer);
      window.cancelAnimationFrame(rolling);
      setHeld(false);
      delete p.cell.dataset.press;
      // Nach langem Drücken oder Ziehen darf das Loslassen nichts öffnen oder auswählen
      if (p.long || p.lifted) swallow = performance.now() + 300;
      if (p.lifted) {
        setDragged(null);
        setPulled(null);
        if (cancelled) latest.current.onCancel();
        else latest.current.onDrop();
      }
    };

    const abort = () => {
      if (press?.long || press?.lifted) aborted = press.pointer;
      end(true);
    };

    const down = (event: PointerEvent) => {
      aborted = null;
      const target = event.target as Element;
      const cell = target.closest<HTMLElement>('[data-area]');
      const grip = target.closest<HTMLElement>('[data-grip]')?.dataset.grip ?? null;
      if (press || !cell || (!grip && target.closest('[data-no-drag]')) || event.button || !event.isPrimary) return;
      const { editing } = latest.current;
      const box = root.getBoundingClientRect();
      const from = { x: event.clientX - box.left, y: event.clientY - box.top };
      const p: Press = { id: cell.dataset.area!, grip, cell, pointer: event.pointerId, x: event.clientX, y: event.clientY, ready: false, long: false, lifted: false, from, last: from, timer: 0 };
      press = p;
      // Maus und Griffe sofort: Ein Zeitgeber käme bei schnellem Losziehen zu spät, und es gälte als Scrollen
      if (grip || (editing && event.pointerType === 'mouse')) {
        p.ready = true;
        return;
      }
      if (!editing) cell.dataset.press = '';
      p.timer = window.setTimeout(
        () => {
          p.ready = true;
          delete cell.dataset.press;
          if (editing) return;
          if (!latest.current.onLongPress(p.id)) {
            press = null;
            return;
          }
          p.long = true;
          setHeld(true);
          buzz();
        },
        editing ? PICK_UP_MS : LONG_PRESS_MS,
      );
    };

    /** Meldet, wo der Finger ist. In der Reihenfolge umgeordnet wird nur, wenn der Finger selbst in ein anderes Feld kommt. Rückt eines von allein unter ihn, sprängen beide sonst hin und her */
    const hover = (p: Press) => {
      const box = root.getBoundingClientRect();
      if (latest.current.onPoint) return latest.current.onPoint({ id: p.id, grip: p.grip, from: p.from, now: { x: point.current.x - box.left, y: point.current.y - box.top } });
      const over = cellAt(point.current);
      const before = cellAt({ x: p.last.x + box.left, y: p.last.y + box.top });
      p.last = { x: point.current.x - box.left, y: point.current.y - box.top };
      if (over && over !== p.id && over !== before) latest.current.onMove?.(p.id, over);
    };

    const roll = () => {
      const p = press;
      if (!p?.lifted) return;
      const own = latest.current.scroller?.current;
      const box = own?.getBoundingClientRect() ?? { top: 0, bottom: window.innerHeight };
      const by = point.current.y < box.top + EDGE_PX ? -EDGE_STEP : point.current.y > box.bottom - EDGE_PX ? EDGE_STEP : 0;
      const target = own ?? document.scrollingElement;
      const before = target?.scrollTop;
      if (by) target?.scrollBy({ top: by, behavior: 'instant' });
      if (target && target.scrollTop !== before) hover(p);
      rolling = window.requestAnimationFrame(roll);
    };

    const move = (event: PointerEvent) => {
      const p = press;
      if (!p || event.pointerId !== p.pointer) return;
      const distance = Math.hypot(event.clientX - p.x, event.clientY - p.y);
      if (!p.ready) {
        if (distance > SCROLL_PX) end();
        return;
      }
      point.current = { x: event.clientX, y: event.clientY };
      if (!p.lifted) {
        if (distance < LIFT_PX) return;
        p.lifted = true;
        if (p.long) latest.current.onLift?.();
        if (p.grip) setPulled(p.id);
        else setDragged(p.id);
        rolling = window.requestAnimationFrame(roll);
      }
      place();
      hover(p);
    };

    const up = (event: PointerEvent) => {
      if (event.pointerId === press?.pointer) end(event.type === 'pointercancel');
      else if (event.pointerId === aborted) {
        // Auch nach dem Abbruch darf erst das Loslassen nichts auslösen
        aborted = null;
        swallow = performance.now() + 300;
      }
    };
    const touchMove = (event: TouchEvent) => press?.ready && event.cancelable && event.preventDefault();
    // Das Menü des Browsers für Links käme sonst beim langen Drücken dazwischen
    const menu = (event: Event) => press && event.preventDefault();
    // Esc bricht nur das Ziehen ab, gespeichert wird nichts
    const key = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !press?.lifted) return;
      event.preventDefault();
      abort();
    };
    stop.current = abort;
    const click = (event: Event) => {
      if (performance.now() > swallow) return;
      swallow = 0;
      event.preventDefault();
      event.stopPropagation();
    };

    /** Finger neben den Symbolen; `done` = lange genug gelegen, das Loslassen darf nichts auslösen */
    let blank: { pointer: number; x: number; y: number; timer: number; done: boolean } | null = null;
    const zone = latest.current.zone?.();
    const endBlank = () => {
      if (!blank) return;
      window.clearTimeout(blank.timer);
      if (blank.done) swallow = performance.now() + 300;
      blank = null;
    };
    const blankDown = (event: PointerEvent) => {
      endBlank();
      const taken = (event.target as Element).closest('[data-area], a, button, input, label, [role=dialog], [data-no-drag]');
      if (taken || latest.current.editing || event.button || !event.isPrimary) return;
      const b = { pointer: event.pointerId, x: event.clientX, y: event.clientY, done: false, timer: 0 };
      blank = b;
      b.timer = window.setTimeout(() => {
        b.done = true;
        latest.current.onBlank?.();
        buzz();
      }, LONG_PRESS_MS);
    };
    const blankMove = (event: PointerEvent) => {
      if (blank && !blank.done && event.pointerId === blank.pointer && Math.hypot(event.clientX - blank.x, event.clientY - blank.y) > SCROLL_PX) endBlank();
    };
    const blankUp = (event: PointerEvent) => event.pointerId === blank?.pointer && endBlank();
    /** Weder das Menü des Browsers noch markierter Text kommen beim langen Drücken dazwischen */
    const blankQuiet = (event: Event) => blank && event.preventDefault();
    zone?.addEventListener('pointerdown', blankDown);
    zone?.addEventListener('contextmenu', blankQuiet);
    document.addEventListener('selectstart', blankQuiet);
    document.addEventListener('pointermove', blankMove);
    document.addEventListener('pointerup', blankUp);
    document.addEventListener('pointercancel', blankUp);

    root.addEventListener('pointerdown', down);
    root.addEventListener('contextmenu', menu);
    root.addEventListener('touchmove', touchMove, { passive: false });
    document.addEventListener('pointermove', move);
    document.addEventListener('pointerup', up);
    document.addEventListener('pointercancel', up);
    // In der Fangphase am Dokument: vor dem Link und vor „Tipp ins Leere“
    document.addEventListener('click', click, true);
    document.addEventListener('keydown', key, true);
    return () => {
      if (press) window.clearTimeout(press.timer);
      press = null;
      endBlank();
      zone?.removeEventListener('pointerdown', blankDown);
      zone?.removeEventListener('contextmenu', blankQuiet);
      document.removeEventListener('selectstart', blankQuiet);
      document.removeEventListener('pointermove', blankMove);
      document.removeEventListener('pointerup', blankUp);
      document.removeEventListener('pointercancel', blankUp);
      window.cancelAnimationFrame(rolling);
      root.removeEventListener('pointerdown', down);
      root.removeEventListener('contextmenu', menu);
      root.removeEventListener('touchmove', touchMove);
      document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerup', up);
      document.removeEventListener('pointercancel', up);
      document.removeEventListener('click', click, true);
      document.removeEventListener('keydown', key, true);
    };
  }, [grid]);

  // Endet das Bearbeiten mitten im Ziehen (Zurück-Taste), gilt der Zug nicht
  const { editing } = options;
  useEffect(() => {
    if (!editing) stop.current?.();
  }, [editing]);

  return { dragged, pulled, held, ghost };
}
