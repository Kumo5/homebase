import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { ZoomIn, ZoomOut } from 'lucide-react';
import { t } from '@/shared/i18n';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/shared/ui/dialog';
import { useImage } from './useImage';
import { CLOSE_UP, distance, follow, keepInside, MAX_SCALE, STEP, WHOLE, zoomTo, type Point, type Size, type View } from './zoom';

/**
 * Foto bildschirmfüllend, für alle Fotos der App. Der Zoom der App ist abgeschaltet (docs/DESIGN.md), deshalb vergrößert
 * diese Ansicht selbst: zwei Finger, Doppeltipp, Mausrad, Klick und die Knöpfe. Schließen mit ×, Esc oder Zurück.
 */
export function ImageViewer({ open, path, name, missing, onClose }: { open: boolean; path: string; name: string; missing?: string; onClose: () => void }) {
  const opener = useRef<HTMLElement | null>(null);
  return (
    <Dialog ownStep open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent
        className="flex h-dvh max-w-none flex-col gap-0 rounded-none p-0 pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] sm:max-w-none [&>[data-slot=dialog-close]]:right-[calc(env(safe-area-inset-right)+0.5rem)] [&>[data-slot=dialog-close]]:top-[calc(env(safe-area-inset-top)+0.25rem)]"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          opener.current = document.activeElement as HTMLElement | null;
          (event.currentTarget as HTMLElement | null)?.focus();
        }}
        // Zurück zum Vorschaubild; ohne DialogTrigger weiß Radix nicht, wohin
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          opener.current?.focus();
        }}
      >
        <DialogTitle className="flex h-13 shrink-0 items-center pr-14 pl-4">
          <span className="truncate">{name}</span>
        </DialogTitle>
        <DialogDescription className="sr-only">{t('files.zoomHint')}</DialogDescription>
        <Stage path={path} name={name} missing={missing ?? t('files.notLoaded')} />
      </DialogContent>
    </Dialog>
  );
}

const TAP_MS = 300;
const TAP_MOVE = 10;
const PAN_KEYS: Record<string, Point> = { ArrowLeft: { x: 80, y: 0 }, ArrowRight: { x: -80, y: 0 }, ArrowUp: { x: 0, y: 80 }, ArrowDown: { x: 0, y: -80 } };

function Stage({ path, name, missing }: { path: string; name: string; missing: string }) {
  const url = useImage(path);
  const [box, setBox] = useState<HTMLDivElement | null>(null);
  const [view, setView] = useState<View>(WHOLE);
  /** Solange Finger oder Maus ziehen, folgt das Foto ohne Übergang */
  const [dragging, setDragging] = useState(false);
  const image = useRef<Size>({ width: 0, height: 0 });
  const fingers = useRef(new Map<number, Point>());
  const gesture = useRef<{ view: View; points: Point[] }>({ view: WHOLE, points: [] });
  const tap = useRef<Point | null>(null);
  const lastTap = useRef<(Point & { time: number }) | null>(null);
  const current = useRef<View>(WHOLE);

  const show = useCallback(
    (next: View) => {
      if (!box) return;
      current.current = keepInside(next, image.current, { width: box.clientWidth, height: box.clientHeight });
      setView(current.current);
    },
    [box],
  );

  /** Mit jedem Finger mehr oder weniger beginnt die Bewegung neu, sonst spränge das Foto */
  const begin = useCallback(() => {
    gesture.current = { view: current.current, points: [...fingers.current.values()].slice(0, 2) };
    setDragging(fingers.current.size > 0);
  }, []);

  /** Mausrad, Knopf, Taste oder Drehen des Geräts, vielleicht mitten im Ziehen: von dort geht das Ziehen weiter */
  const jump = useCallback(
    (next: View) => {
      show(next);
      tap.current = null;
      if (fingers.current.size) begin();
    },
    [show, begin],
  );

  useLayoutEffect(() => {
    if (!box) return;
    const place = (event: { clientX: number; clientY: number }) => placeIn(box, event);
    // React meldet das Mausrad „passiv“ an, dort ließe sich das Scrollen nicht verhindern
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      const pixels = event.deltaMode === 1 ? event.deltaY * 16 : event.deltaY;
      // Zwei Finger auf dem Touchpad kommen als Mausrad mit Strg an, in kleinen Schritten
      jump(zoomTo(current.current, current.current.scale * Math.exp(-pixels * (event.ctrlKey ? 0.01 : 0.002)), place(event)));
    };
    box.addEventListener('wheel', wheel, { passive: false });
    // Handy gedreht: Foto bleibt im Bild
    const resized = new ResizeObserver(() => jump(current.current));
    resized.observe(box);
    return () => {
      box.removeEventListener('wheel', wheel);
      resized.disconnect();
    };
  }, [box, jump]);

  function down(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    const at = placeIn(event.currentTarget, event);
    fingers.current.set(event.pointerId, at);
    tap.current = fingers.current.size === 1 ? at : null;
    begin();
  }

  function move(event: PointerEvent<HTMLDivElement>) {
    if (!fingers.current.has(event.pointerId)) return;
    const at = placeIn(event.currentTarget, event);
    fingers.current.set(event.pointerId, at);
    if (tap.current && distance(tap.current, at) > TAP_MOVE) tap.current = null;
    if (!tap.current) show(follow(gesture.current.view, gesture.current.points, [...fingers.current.values()].slice(0, 2)));
  }

  function end(event: PointerEvent<HTMLDivElement>) {
    if (!fingers.current.delete(event.pointerId)) return;
    const at = tap.current;
    tap.current = null;
    begin();
    if (!at || event.type !== 'pointerup') {
      lastTap.current = null;
      return;
    }
    const before = lastTap.current;
    const again = before !== null && event.timeStamp - before.time < TAP_MS && distance(before, at) < 3 * TAP_MOVE;
    lastTap.current = again ? null : { ...at, time: event.timeStamp };
    // Mit der Maus reicht ein Klick, der zweite eines Doppelklicks zählt nicht. Am Bildschirm erst der Doppeltipp.
    if (event.pointerType === 'mouse' ? again : !again) return;
    show(current.current.scale > 1 ? WHOLE : zoomTo(current.current, CLOSE_UP, at));
  }

  const step = (factor: number) => jump(zoomTo(current.current, current.current.scale * factor, { x: 0, y: 0 }));

  function key(event: KeyboardEvent) {
    const pan = PAN_KEYS[event.key];
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === '+' || event.key === '=') step(STEP);
    else if (event.key === '-') step(1 / STEP);
    else if (event.key === '0') jump(WHOLE);
    else if (pan) jump({ ...current.current, x: current.current.x + pan.x, y: current.current.y + pan.y });
    else return;
    event.preventDefault();
  }
  // Der Fokus liegt auf dem Fenster selbst oder auf einem Knopf darin
  useLayoutEffect(() => {
    const dialog = box?.closest('[role=dialog]');
    const listener = (event: Event) => key(event as unknown as KeyboardEvent);
    dialog?.addEventListener('keydown', listener);
    return () => dialog?.removeEventListener('keydown', listener);
  });

  // Vorgelesen wird erst, wenn die Bewegung zu Ende ist
  const percent = Math.round(view.scale * 100);
  const [spoken, setSpoken] = useState(percent);
  useEffect(() => {
    const timer = setTimeout(() => setSpoken(percent), 600);
    return () => clearTimeout(timer);
  }, [percent]);

  if (!url) return <p className="m-auto max-w-sm p-6 text-center text-muted-foreground">{missing}</p>;
  return (
    <>
      <div
        ref={setBox}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={end}
        onPointerCancel={end}
        className={cn('min-h-0 flex-1 touch-none overflow-hidden select-none', view.scale > 1 ? (dragging ? 'cursor-grabbing' : 'cursor-zoom-out') : 'cursor-zoom-in')}
      >
        <img
          src={url}
          alt={name}
          draggable={false}
          onLoad={(event) => {
            image.current = { width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight };
            show(current.current);
          }}
          style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})` }}
          className={cn('size-full object-contain', dragging ? '' : 'transition-transform duration-150')}
        />
      </div>
      <div className="flex shrink-0 items-center justify-center gap-2 py-2">
        {/* aria-disabled statt disabled: Der Fokus bleibt auf dem Knopf, wenn es nicht weiter geht */}
        <Button variant="secondary" size="icon" aria-label={t('files.zoomOut')} title={t('files.zoomOut')} aria-disabled={view.scale <= 1} className="aria-disabled:opacity-50" onClick={() => step(1 / STEP)}>
          <ZoomOut aria-hidden />
        </Button>
        <span aria-hidden className="min-w-16 text-center text-sm text-muted-foreground tabular-nums">
          {t('files.zoomLevel', { percent })}
        </span>
        <span role="status" className="sr-only">
          {t('files.zoomLevel', { percent: spoken })}
        </span>
        <Button variant="secondary" size="icon" aria-label={t('files.zoomIn')} title={t('files.zoomIn')} aria-disabled={view.scale >= MAX_SCALE} className="aria-disabled:opacity-50" onClick={() => step(STEP)}>
          <ZoomIn aria-hidden />
        </Button>
      </div>
    </>
  );
}

/** Stelle vom Mittelpunkt der Fläche aus */
function placeIn(box: HTMLElement, event: { clientX: number; clientY: number }): Point {
  const area = box.getBoundingClientRect();
  return { x: event.clientX - area.left - area.width / 2, y: event.clientY - area.top - area.height / 2 };
}
