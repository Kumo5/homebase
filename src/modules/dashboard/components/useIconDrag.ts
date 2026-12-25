import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';

/** So lange ruhig halten, bis das Bearbeiten beginnt; danach zieht derselbe Finger weiter */
const LONG_PRESS_MS = 500;
/** Im Bearbeiten-Modus: kurz halten, damit Wischen weiter scrollt. Mit der Maus sofort. */
const PICK_UP_MS = 180;
/** Bewegt sich der Finger vorher weiter, ist es Scrollen */
const SCROLL_PX = 10;
const LIFT_PX = 6;

type Press = { id: string; cell: HTMLElement; pointer: number; x: number; y: number; ready: boolean; long: boolean; lifted: boolean; over: string | null; timer: number };

type Options = {
  /** enthält die Symbole, jedes mit `data-area="<id>"`; Knöpfe darin mit `data-no-drag` */
  grid: RefObject<HTMLElement | null>;
  editing: boolean;
  onLongPress: () => void;
  onMove: (id: string, over: string) => void;
  onDrop: () => void;
  /** vom System unterbrochen (Anruf, Systemgeste): nichts speichern */
  onCancel: () => void;
};

/**
 * Symbole wie auf einem Handy-Homescreen: lange drücken startet das Bearbeiten, ziehen verschiebt. Kurzes Antippen und Scrollen bleiben,
 * wie sie sind. `ghost` gehört an das Abbild unter dem Finger, `dragged` ist das gezogene Symbol.
 */
export function useIconDrag({ grid, ...options }: Options): { dragged: string | null; ghost: RefObject<HTMLDivElement | null> } {
  const latest = useRef(options);
  useEffect(() => {
    latest.current = options;
  });
  const [dragged, setDragged] = useState<string | null>(null);
  const ghost = useRef<HTMLDivElement>(null);
  const point = useRef({ x: 0, y: 0 });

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

    const end = (cancelled = false) => {
      const p = press;
      press = null;
      if (!p) return;
      window.clearTimeout(p.timer);
      delete p.cell.dataset.press;
      // Nach langem Drücken oder Ziehen darf das Loslassen nichts öffnen oder auswählen
      if (p.long || p.lifted) swallow = performance.now() + 300;
      if (p.lifted) {
        setDragged(null);
        if (cancelled) latest.current.onCancel();
        else latest.current.onDrop();
      }
    };

    const down = (event: PointerEvent) => {
      const target = event.target as Element;
      const cell = target.closest<HTMLElement>('[data-area]');
      if (press || !cell || target.closest('[data-no-drag]') || event.button || !event.isPrimary) return;
      const { editing } = latest.current;
      const p: Press = { id: cell.dataset.area!, cell, pointer: event.pointerId, x: event.clientX, y: event.clientY, ready: false, long: false, lifted: false, over: null, timer: 0 };
      press = p;
      if (!editing) cell.dataset.press = '';
      p.timer = window.setTimeout(
        () => {
          p.ready = true;
          delete cell.dataset.press;
          if (editing) return;
          p.long = true;
          navigator.vibrate?.(10);
          latest.current.onLongPress();
        },
        editing ? (event.pointerType === 'mouse' ? 0 : PICK_UP_MS) : LONG_PRESS_MS,
      );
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
        setDragged(p.id);
      }
      place();
      const over = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>('[data-area]')?.dataset.area ?? null;
      // Nur beim Wechsel: Sonst sprängen zwei Symbole unter dem Finger hin und her
      if (over && over !== p.id && over !== p.over) latest.current.onMove(p.id, over);
      p.over = over;
    };

    const up = (event: PointerEvent) => event.pointerId === press?.pointer && end(event.type === 'pointercancel');
    const touchMove = (event: TouchEvent) => press?.ready && event.cancelable && event.preventDefault();
    // Das Menü des Browsers für Links käme sonst beim langen Drücken dazwischen
    const menu = (event: Event) => press && event.preventDefault();
    const click = (event: Event) => {
      if (performance.now() > swallow) return;
      swallow = 0;
      event.preventDefault();
      event.stopPropagation();
    };

    root.addEventListener('pointerdown', down);
    root.addEventListener('contextmenu', menu);
    root.addEventListener('touchmove', touchMove, { passive: false });
    document.addEventListener('pointermove', move);
    document.addEventListener('pointerup', up);
    document.addEventListener('pointercancel', up);
    // In der Fangphase am Dokument: vor dem Link und vor „Tipp ins Leere“
    document.addEventListener('click', click, true);
    return () => {
      if (press) window.clearTimeout(press.timer);
      root.removeEventListener('pointerdown', down);
      root.removeEventListener('contextmenu', menu);
      root.removeEventListener('touchmove', touchMove);
      document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerup', up);
      document.removeEventListener('pointercancel', up);
      document.removeEventListener('click', click, true);
    };
  }, [grid]);

  return { dragged, ghost };
}
