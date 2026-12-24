import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { t } from '@/shared/i18n';
import { dayLabel, daysBetween } from '@/shared/lib/days';
import { cn } from '@/shared/lib/utils';
import { colorClasses } from '@/shared/ui/colors';
import { moved, snapTime, toMinutes, type MoveTo } from '../data/move';
import type { Occurrence } from '../data/occurrences';
import { shortWhen } from './describe';

/** So lange liegt der Finger still, bis sich der Termin abhebt */
const HOLD_MS = 400;
const TOUCH_SLOP = 8;
const MOUSE_SLOP = 5;
/** In diesem Streifen am Rand rollt die Zeitleiste mit */
const EDGE_PX = 44;
const FLOAT_WIDTH = 200;

/** Macht ein Element zum Griff eines Termins. `day` = Tag, an dem es steht (Mehrtägiges steht an mehreren). */
export const movable = (item: Occurrence, day: string) => ({ 'data-move': item.key, 'data-move-day': day });
/** Kein Markieren und keine Lupe beim langen Drücken; der gezogene Termin ist an seinem Platz nur noch blass zu sehen */
export const movableClass = 'select-none [-webkit-touch-callout:none] data-moving:opacity-40';
/** Tag, über dem man gerade ist (`data-day` macht ihn zum Ziel) */
export const dropClass = 'data-drop:bg-mod-calendar/25 data-drop:ring-2 data-drop:ring-mod-calendar data-drop:ring-inset';

type Shown = { item: Occurrence; label: string; snapped: boolean };

type Grab = {
  item: Occurrence;
  /** Tag, an dem er angefasst wurde */
  day: string;
  source: HTMLElement;
  /** Nur in der Zeitleiste: Spalte der Stunden, angefasste Stelle und Kästchen in Minuten */
  grid: { lane: HTMLElement; at: number; top: number; length: number } | null;
  x: number;
  y: number;
};

/**
 * Termine mit dem Finger (lange drücken) oder der Maus (sofort) verschieben. Griffe tragen `movable(…)`, Ziele sind Tage mit
 * `data-day` und die Zeitleiste (`data-hours`). Gespeichert wird hier nichts: `onMove` meldet beim Loslassen, wohin.
 * Während des Ziehens zeichnet React nur neu, wenn sich das Ziel ändert; alles andere läuft direkt am Element.
 */
export function MoveZone({
  zoneRef,
  enabled,
  today,
  find,
  onMove,
  className,
  children,
}: {
  zoneRef: RefObject<HTMLDivElement | null>;
  /** false bei Gästen */
  enabled: boolean;
  today: string;
  find: (key: string) => Occurrence | undefined;
  onMove: (item: Occurrence, to: MoveTo) => void;
  className?: string;
  children: ReactNode;
}) {
  const [shown, setShown] = useState<Shown | null>(null);
  const layer = useRef<HTMLDivElement>(null);
  const place = useRef<() => void>(() => {});
  const latest = useRef({ today, find, onMove });
  latest.current = { today, find, onMove };

  // Das Kästchen erscheint gleich an der richtigen Stelle
  useLayoutEffect(() => place.current(), [shown]);

  useEffect(() => {
    const zone = zoneRef.current;
    if (!zone || !enabled) return;
    let grab: Grab | null = null;
    let lifted = false;
    let liftY = 0;
    let timer = 0;
    let frame = 0;
    let target: MoveTo | null = null;
    let cell: HTMLElement | null = null;
    let label = '';
    let release = () => {};

    function begin(event: Event, x: number, y: number): boolean {
      const hit = event.target instanceof Element ? event.target : null;
      // Manche Browser melden in einem Knopf nur den Knopf selbst (Titel im Monat), dann entscheidet die Stelle
      const source =
        hit?.closest<HTMLElement>('[data-move]') ??
        [...(hit?.closest('button')?.querySelectorAll<HTMLElement>('[data-move]') ?? [])].find((el) => {
          const box = el.getBoundingClientRect();
          return x >= box.left && x <= box.right && y >= box.top && y <= box.bottom;
        });
      const item = source && latest.current.find(source.dataset.move!);
      if (!source || !item) return false;
      const lane = source.closest<HTMLElement>('[data-hours]');
      let grid: Grab['grid'] = null;
      if (lane && item.start_time) {
        const box = lane.getBoundingClientRect();
        const minute = (24 * 60) / box.height;
        const own = source.getBoundingClientRect();
        grid = { lane, at: (y - box.top) * minute, top: (own.top - box.top) * minute, length: own.height * minute };
      }
      grab = { item, day: source.dataset.moveDay!, source, grid, x, y };
      return true;
    }

    /** Wohin zeigt der Finger? */
    function aim() {
      if (!grab) return;
      const { item, day, grid, x, y } = grab;
      const under = document.elementFromPoint(x, y);
      const found = under && zone!.contains(under) ? under.closest<HTMLElement>('[data-day]') : null;
      if (found !== cell) {
        cell?.removeAttribute('data-drop');
        found?.setAttribute('data-drop', '');
        cell = found;
      }
      target = null;
      let snapped = false;
      if (found) target = { days: daysBetween(day, found.dataset.day!), time: null };
      else if (grid) {
        const box = grid.lane.getBoundingClientRect();
        const view = grid.lane.closest('[data-grid]')!.getBoundingClientRect();
        if (y > view.top - EDGE_PX / 2 && y < view.bottom + EDGE_PX / 2 && x > view.left && x < view.right) {
          target = { days: 0, time: snapTime(item.start_time!, ((y - box.top) / box.height) * 24 * 60 - grid.at) };
          snapped = true;
        }
      }
      const next = target && moved(item, target);
      const text = next ? (found ? `${dayLabel(next.starts_on, latest.current.today)}${next.start_time ? `, ${shortWhen(next, next.starts_on, latest.current.today)}` : ''}` : shortWhen(next, next.starts_on, latest.current.today)) : t('calendar.move.stay');
      const key = `${text} ${snapped}`;
      if (key !== label) {
        label = key;
        setShown({ item, label: text, snapped });
      }
      place.current();
    }

    place.current = () => {
      const box = layer.current;
      if (!grab || !box) return;
      const { item, grid, x, y } = grab;
      if (target && grid && !cell) {
        const lane = grid.lane.getBoundingClientRect();
        const view = grid.lane.closest('[data-grid]')!.getBoundingClientRect();
        const px = lane.height / (24 * 60);
        const shift = target.time ? toMinutes(target.time) - toMinutes(item.start_time!) : 0;
        const height = Math.max(44, grid.length * px);
        const top = lane.top + Math.min((grid.top + shift) * px, lane.height - height);
        Object.assign(box.style, {
          left: `${lane.left}px`,
          top: `${top}px`,
          width: `${lane.width}px`,
          height: `${height}px`,
          // Was unter den Rand der Zeitleiste rutscht, bleibt verdeckt
          clipPath: `inset(${Math.max(0, view.top - top)}px 0 ${Math.max(0, top + height - view.bottom)}px 0)`,
        });
        return;
      }
      const width = Math.min(FLOAT_WIDTH, window.innerWidth - 16);
      const height = box.offsetHeight;
      const above = y - height - 28;
      Object.assign(box.style, {
        left: `${Math.min(window.innerWidth - width - 8, Math.max(8, x - width / 2))}px`,
        // Über dem Finger, ganz oben darunter
        top: `${above < 8 ? y + 36 : above}px`,
        width: `${width}px`,
        height: '',
        clipPath: '',
      });
    };

    function tick() {
      if (!grab) return;
      const { grid, x, y } = grab;
      if (grid && !cell) {
        const view = grid.lane.closest<HTMLElement>('[data-grid]')!;
        const box = view.getBoundingClientRect();
        const bottom = Math.min(box.bottom, window.innerHeight);
        // Weiter oben (auf dem Weg zur Wochenleiste) bleibt sie stehen
        if (x > box.left && x < box.right && y > box.top - EDGE_PX / 2 && y < box.bottom + EDGE_PX / 2) {
          const into = y < box.top + EDGE_PX ? y - box.top - EDGE_PX : y > bottom - EDGE_PX ? y - bottom + EDGE_PX : 0;
          // Erst wenn der Finger zum Rand hin zieht, nicht schon beim Abheben am Rand
          if (into && Math.sign(into) * (y - liftY) > TOUCH_SLOP) view.scrollTop += Math.sign(into) * Math.min(10, 2 + Math.abs(into) / 5);
        }
      }
      // Am quer gehaltenen Handy kann die Wochenleiste oberhalb des Bildschirms liegen
      if (y < EDGE_PX / 2 && liftY - y > TOUCH_SLOP && window.scrollY > 0) window.scrollBy(0, -8);
      aim();
      frame = requestAnimationFrame(tick);
    }

    function lift() {
      if (!grab) return;
      lifted = true;
      liftY = grab.y;
      label = '';
      for (const el of zone!.querySelectorAll(`[data-move="${CSS.escape(grab.item.key)}"]`)) el.setAttribute('data-moving', '');
      document.body.style.userSelect = 'none';
      window.addEventListener('keydown', onKey, true);
      window.addEventListener('blur', cancel);
      frame = requestAnimationFrame(tick);
      aim();
    }

    function end(commit: boolean) {
      window.clearTimeout(timer);
      release();
      release = () => {};
      const done = grab;
      if (lifted) {
        if (commit) aim();
        cancelAnimationFrame(frame);
        for (const el of zone!.querySelectorAll('[data-moving]')) el.removeAttribute('data-moving');
        cell?.removeAttribute('data-drop');
        document.body.style.userSelect = '';
        window.removeEventListener('keydown', onKey, true);
        window.removeEventListener('blur', cancel);
        setShown(null);
      }
      const to = lifted && commit ? target : null;
      grab = null;
      lifted = false;
      target = null;
      cell = null;
      if (done && to && (to.days || to.time)) latest.current.onMove(done.item, to);
    }
    const cancel = () => end(false);

    function onKey(event: KeyboardEvent) {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      cancel();
      // Die Maustaste ist noch gedrückt
      window.addEventListener('pointerup', swallowClick, { capture: true, once: true });
    }

    /** Das Loslassen der Maus soll nicht auch noch etwas öffnen */
    function swallowClick() {
      window.addEventListener('click', own, { capture: true, once: true });
      window.setTimeout(() => window.removeEventListener('click', own, true));
    }

    /** Hält Browser und GestureZone ab: Beim Ziehen wird weder gerollt noch gewischt, das Loslassen ist kein Tipp */
    const own = (event: Event) => {
      if (event.cancelable) event.preventDefault();
      event.stopImmediatePropagation();
    };

    function onTouchStart(event: TouchEvent) {
      if (lifted) {
        // Ein verpasstes Loslassen darf nichts blockieren; ein zweiter Finger zählt nicht
        if (event.touches.length > event.changedTouches.length) return own(event);
        cancel();
      } else if (grab) cancel();
      const touch = event.touches[0];
      if (event.touches.length !== 1 || !touch || !begin(event, touch.clientX, touch.clientY)) return;
      const finger = touch.identifier;
      // Am berührten Element: Verschwindet es, kommen seine Ereignisse nur noch dort an
      const at = event.target!;
      const mine = (e: TouchEvent) => [...e.changedTouches].find((one) => one.identifier === finger);
      const onMoveTouch = (e: Event) => {
        const now = mine(e as TouchEvent);
        if (lifted) own(e);
        if (!grab || !now) return;
        if (!lifted) {
          if (Math.hypot(now.clientX - grab.x, now.clientY - grab.y) >= TOUCH_SLOP) cancel();
          return;
        }
        grab.x = now.clientX;
        grab.y = now.clientY;
      };
      const onEndTouch = (e: Event) => {
        if (lifted) own(e);
        if (mine(e as TouchEvent)) end(true);
      };
      const onMenu = (e: Event) => e.preventDefault();
      at.addEventListener('touchmove', onMoveTouch, { passive: false });
      at.addEventListener('touchend', onEndTouch, { passive: false });
      at.addEventListener('touchcancel', cancel);
      at.addEventListener('contextmenu', onMenu);
      release = () => {
        at.removeEventListener('touchmove', onMoveTouch);
        at.removeEventListener('touchend', onEndTouch);
        at.removeEventListener('touchcancel', cancel);
        // Das Menü zum langen Drücken kommt manchmal erst nach dem Loslassen
        window.setTimeout(() => at.removeEventListener('contextmenu', onMenu), 500);
      };
      timer = window.setTimeout(() => {
        navigator.vibrate?.(10);
        lift();
      }, HOLD_MS);
    }

    function onPointerDown(event: PointerEvent) {
      if (event.pointerType !== 'mouse' || event.button !== 0) return;
      if (grab) cancel();
      if (!begin(event, event.clientX, event.clientY)) return;
      const onPointerMove = (e: PointerEvent) => {
        if (!grab) return;
        // Außerhalb des Fensters losgelassen
        if (!(e.buttons & 1)) return cancel();
        const far = Math.hypot(e.clientX - grab.x, e.clientY - grab.y) > MOUSE_SLOP;
        if (!lifted && !far) return;
        grab.x = e.clientX;
        grab.y = e.clientY;
        if (!lifted) lift();
      };
      const onPointerUp = () => {
        if (lifted) swallowClick();
        end(true);
      };
      window.addEventListener('pointermove', onPointerMove);
      window.addEventListener('pointerup', onPointerUp);
      window.addEventListener('pointercancel', cancel);
      release = () => {
        window.removeEventListener('pointermove', onPointerMove);
        window.removeEventListener('pointerup', onPointerUp);
        window.removeEventListener('pointercancel', cancel);
      };
    }

    // Safari hält das Rollen nur auf, wenn schon vor der Berührung jemand auf touchmove hört
    const ready = () => undefined;
    zone.addEventListener('touchmove', ready, { passive: false });
    zone.addEventListener('touchstart', onTouchStart, { capture: true, passive: false });
    zone.addEventListener('pointerdown', onPointerDown, true);
    return () => {
      cancel();
      zone.removeEventListener('touchmove', ready);
      zone.removeEventListener('touchstart', onTouchStart, true);
      zone.removeEventListener('pointerdown', onPointerDown, true);
    };
  }, [enabled, zoneRef]);

  return (
    <div ref={zoneRef} className={className}>
      {children}
      {shown ? (
        <div ref={layer} aria-hidden data-move-layer className="pointer-events-none fixed z-50">
          <div className={cn('flex h-full flex-col overflow-hidden rounded-md border-l-4 bg-card shadow-float ring-2 ring-mod-calendar', colorClasses(shown.item.color).border)}>
            <div className={cn('min-h-0 flex-1 px-1.5 py-1', colorClasses(shown.item.color).soft)}>
              <span className="line-clamp-1 text-sm font-medium [overflow-wrap:anywhere]">{shown.item.title}</span>
              <span className={cn('block text-sm font-semibold tabular-nums', shown.snapped && 'truncate')}>{shown.label}</span>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
