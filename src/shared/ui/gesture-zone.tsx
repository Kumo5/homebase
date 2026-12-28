import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';
import { animate, calm } from '@/shared/lib/motion';
import { atEdge, axisOf, swipeStep } from '@/shared/lib/swipe';
import { cn } from '@/shared/lib/utils';

type Point = { x: number; y: number };

export type Gestures = {
  /** null = hier wird nicht gewischt */
  swipe: { can: (step: 1 | -1) => boolean; go: (step: 1 | -1) => void } | null;
  /** null = hier wird nicht gezoomt. `factor` 2 = Finger doppelt so weit auseinander, `y` = Mitte der Finger am Bildschirm */
  pinch: { start: () => void; move: (factor: number, y: number) => void; end: () => void } | null;
};

function glide(zone: HTMLElement, from: number) {
  zone.style.transform = '';
  if (from) animate(zone, [{ transform: `translateX(${from}px)` }, { transform: 'none' }], 220);
}

/**
 * Wischen (ein Finger) und Zoomen (zwei Finger) auf einer Fläche. Nur Berührungen, die Maus hat die Knöpfe. Bewusst
 * Touch- statt Pointer-Ereignisse: Nur sie lassen sich noch aufhalten, wenn der Browser selbst rollen will.
 * `start` sagt, wo man ist, und wird als Text verglichen (Kalender: der erste Tag des gezeigten Zeitraums, Finanzen: die Nummer des Reiters). Wechselt er, gleitet der neue Inhalt von der Seite herein, auch nach
 * Pfeil, „Heute“ oder einem Tipp auf einen anderen Tag. Ändert sich nur, wie lang der Zeitraum ist
 * (`span`: Monat auf eine Woche eingeklappt), gleitet nichts. Bereiche mit `data-no-swipe` behandeln ihre Berührungen selbst.
 */
export function GestureZone({ start: begins, span = '', className, children, ...gestures }: Gestures & { start: string; span?: string; className?: string; children: ReactNode }) {
  const zone = useRef<HTMLDivElement>(null);
  const latest = useRef<Gestures>(gestures);
  latest.current = gestures;
  /** Hier beginnt der neue Inhalt nach dem Wischen */
  const arriving = useRef(0);

  const before = useRef(begins);
  const spanBefore = useRef(span);
  useLayoutEffect(() => {
    const resized = spanBefore.current !== span;
    spanBefore.current = span;
    if (before.current === begins) return;
    const side = begins > before.current ? 1 : -1;
    before.current = begins;
    if (!zone.current || resized) return;
    if (arriving.current) glide(zone.current, arriving.current);
    else animate(zone.current, [{ transform: `translateX(${side * 48}px)`, opacity: 0.2 }, { transform: 'none', opacity: 1 }]);
    arriving.current = 0;
  }, [begins, span]);

  useEffect(() => {
    const element = zone.current;
    if (!element) return;
    const area = element;
    /** maybe = Richtung noch offen, idle = bis alle Finger weg sind, passiert nichts mehr */
    let mode: 'idle' | 'maybe' | 'swipe' | 'pinch' = 'idle';
    const fingers = new Map<number, Point>();
    let start: Point = { x: 0, y: 0 };
    let spread = 1;
    let shown = 0;
    /** Bis alle Finger weg sind, wird aus dem Loslassen kein Tipp mehr */
    let gestured = false;
    let trail: { x: number; at: number }[] = [];
    // Beim Zoomen verschwindet oft der Tag unter dem Finger. Seine Ereignisse kommen dann nur noch bei ihm selbst an.
    const targets = new Set<EventTarget>();

    const distance = () => {
      const [a, b] = [...fingers.values()];
      return a && b ? Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)) : 1;
    };
    const note = (event: TouchEvent) => {
      for (const touch of event.changedTouches) if (fingers.has(touch.identifier)) fingers.set(touch.identifier, { x: touch.clientX, y: touch.clientY });
    };
    const hold = (event: TouchEvent) => {
      if (event.cancelable) event.preventDefault();
    };
    const release = () => {
      for (const target of targets) {
        target.removeEventListener('touchmove', onMove as EventListener);
        target.removeEventListener('touchend', onEnd as EventListener);
        target.removeEventListener('touchcancel', onCancel as EventListener);
      }
      targets.clear();
    };
    const stop = () => {
      if (mode === 'swipe') glide(area, shown);
      if (mode === 'pinch') latest.current.pinch?.end();
      mode = 'idle';
      shown = 0;
    };

    function onStart(event: TouchEvent) {
      if (event.target instanceof Element && event.target.closest('[data-no-swipe]')) return;
      // Ein verpasstes Loslassen darf nichts blockieren
      if (event.touches.length === event.changedTouches.length) {
        stop();
        fingers.clear();
        release();
        area.style.transform = '';
        gestured = false;
      }
      for (const touch of event.changedTouches) fingers.set(touch.identifier, { x: touch.clientX, y: touch.clientY });
      if (event.target && !targets.has(event.target)) {
        targets.add(event.target);
        event.target.addEventListener('touchmove', onMove as EventListener, { passive: false });
        event.target.addEventListener('touchend', onEnd as EventListener, { passive: false });
        event.target.addEventListener('touchcancel', onCancel as EventListener);
      }
      const { swipe, pinch } = latest.current;
      if (fingers.size === 1) {
        start = [...fingers.values()][0]!;
        trail = [{ x: start.x, at: event.timeStamp }];
        mode = swipe && !atEdge(start.x, window.innerWidth) ? 'maybe' : 'idle';
        return;
      }
      stop();
      // Rollt der Browser schon, lässt er sich nicht mehr aufhalten: Zoomen arbeitete dagegen an
      if (fingers.size !== 2 || !pinch || !event.cancelable) return;
      hold(event);
      mode = 'pinch';
      gestured = true;
      spread = distance();
      pinch.start();
    }

    function onMove(event: TouchEvent) {
      note(event);
      if (mode === 'pinch') {
        hold(event);
        const [a, b] = [...fingers.values()];
        if (a && b) latest.current.pinch?.move(distance() / spread, (a.y + b.y) / 2);
        return;
      }
      const now = [...fingers.values()][0];
      if (!now || (mode !== 'maybe' && mode !== 'swipe')) return;
      const dx = now.x - start.x;
      if (mode === 'maybe') {
        const axis = axisOf(dx, now.y - start.y);
        if (!axis) return;
        mode = axis === 'x' ? 'swipe' : 'idle';
        if (mode === 'idle') return;
        gestured = true;
      }
      hold(event);
      trail = [...trail.filter((p) => event.timeStamp - p.at < 100), { x: now.x, at: event.timeStamp }];
      // Am Ende zieht es sich nur noch schwer
      shown = latest.current.swipe?.can(dx < 0 ? 1 : -1) ? dx : dx / 4;
      if (!calm()) area.style.transform = `translateX(${shown}px)`;
    }

    function onEnd(event: TouchEvent) {
      note(event);
      const before = mode;
      // Sonst wäre das Loslassen auch noch ein Tipp auf den Tag darunter
      if (gestured) hold(event);
      for (const touch of event.changedTouches) fingers.delete(touch.identifier);
      if (before === 'swipe') {
        const { swipe } = latest.current;
        const first = trail.find((p) => event.timeStamp - p.at < 100);
        const last = trail[trail.length - 1]!;
        const speed = first && event.timeStamp > first.at ? (last.x - first.x) / (event.timeStamp - first.at) : 0;
        const step = swipeStep(last.x - start.x, speed, area.clientWidth);
        if (step && swipe?.can(step)) {
          arriving.current = step * area.clientWidth + shown;
          mode = 'idle';
          shown = 0;
          swipe.go(step);
        }
      }
      stop();
      if (!fingers.size) release();
    }

    function onCancel(event: TouchEvent) {
      for (const touch of event.changedTouches) fingers.delete(touch.identifier);
      stop();
      if (!fingers.size) release();
    }

    // Safari hält das Rollen nur auf, wenn schon vor der Berührung jemand auf touchmove hört
    const ready = () => undefined;
    area.addEventListener('touchmove', ready, { passive: false });
    area.addEventListener('touchstart', onStart, { passive: false });
    return () => {
      area.removeEventListener('touchmove', ready);
      area.removeEventListener('touchstart', onStart);
      release();
      area.style.transform = '';
    };
  }, []);

  return (
    <div ref={zone} className={cn('touch-pan-y', className)}>
      {children}
    </div>
  );
}
