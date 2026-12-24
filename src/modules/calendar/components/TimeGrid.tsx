import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { Lock } from 'lucide-react';
import { t } from '@/shared/i18n';
import { cn } from '@/shared/lib/utils';
import { colorClasses } from '@/shared/ui/colors';
import type { Occurrence } from '../data/occurrences';
import { keepTime } from '../data/gestures';
import { dayLayout, firstHour } from '../data/periods';
import { fullDay, shortWhen } from './describe';
import { movable, movableClass } from './MoveZone';
import { useRoom } from './useRoom';

/** So hoch ist ein Kästchen mindestens, damit man es gut trifft */
const MIN_BLOCK_PX = 44;
const HOURS = Array.from({ length: 24 }, (_, hour) => hour);
/** Niedriger wird die Zeitleiste nie, etwa am quer gehaltenen Handy oder unter vielen Aufgaben */
const MIN_GRID_PX = 240;

function useNow(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  return now;
}

/** Für Bildschirmleser und als Hinweis beim Überfahren: Titel, Tag und Uhrzeit, sichtbar ist oft nur ein Teil davon */
function describeItem(item: Occurrence, day: string, today: string): string {
  const title = item.event.visibility === 'private' ? `${t('calendar.private')}: ${item.title}` : item.title;
  return `${title}, ${fullDay(day)}, ${shortWhen(item, day, today)}`;
}

/** Schloss vor dem Titel von „Nur für mich“ */
export const PrivateMark = ({ item }: { item: Occurrence }) =>
  item.event.visibility === 'private' ? (
    <>
      <Lock aria-hidden className="mr-1 inline size-3 align-[-1px]" />
      <span className="sr-only">{t('calendar.private')}: </span>
    </>
  ) : null;

/** Linien zwischen den Stunden, sobald genug Platz ist: halbe Stunden, ganz groß auch Viertelstunden */
const between = (hourPx: number): readonly number[] => (hourPx >= 160 ? [15, 30, 45] : hourPx >= 72 ? [30] : []);
/** Ab hier steht auch an der halben Stunde die Uhrzeit */
const HALF_LABEL_PX = 100;

/** Zeitleiste eines Tages von 0 bis 0 Uhr, füllt den Bildschirm und rollt in sich */
export function TimeGrid({
  day,
  items,
  today,
  onOpen,
  onCreate,
  hourPx,
  anchor,
}: {
  day: string;
  items: readonly Occurrence[];
  today: string;
  onOpen: (item: Occurrence) => void;
  /** fehlt bei Gästen */
  onCreate?: (day: string, hour: number) => void;
  /** Höhe einer Stunde */
  hourPx: number;
  /** Mitte der zwei Finger am Bildschirm; null = über das Menü gezoomt */
  anchor: RefObject<number | null>;
}) {
  const now = useNow();
  const scroller = useRef<HTMLDivElement>(null);
  const room = useRoom(scroller);
  const blocks = useMemo(() => dayLayout(items, day, (MIN_BLOCK_PX / hourPx) * 60).blocks, [items, day, hourPx]);
  const hours = useRef<HTMLDivElement>(null);
  const shownPx = useRef(hourPx);
  /** Rollstelle vor dem Verkleinern: Danach hat der Browser sie am Tagesende schon gekürzt */
  const scrolled = useRef(0);
  const scrollTo = (view: HTMLElement, top: number) => {
    view.scrollTop = top;
    scrolled.current = view.scrollTop;
  };

  // Nur beim Wechsel des Tages rollen, nicht bei jeder Änderung eines Termins
  const latest = useRef(blocks);
  latest.current = blocks;
  useLayoutEffect(() => {
    const hour = firstHour(latest.current, day === today ? new Date() : null);
    if (scroller.current) scrollTo(scroller.current, hour * shownPx.current);
  }, [day, today]);

  // Beim Strecken bleibt die Uhrzeit unter den Fingern (sonst in der Mitte) stehen
  useLayoutEffect(() => {
    const before = shownPx.current;
    const view = scroller.current;
    if (!view || !hours.current || before === hourPx) return;
    shownPx.current = hourPx;
    const head = hours.current.offsetTop;
    const y = anchor.current === null ? view.clientHeight / 2 - head : anchor.current - view.getBoundingClientRect().top - head;
    scrollTo(view, keepTime(scrolled.current, y, before, hourPx));
  }, [hourPx, anchor]);

  const lines = between(hourPx);
  return (
    <div
      ref={scroller}
      data-grid
      onScroll={(event) => {
        scrolled.current = event.currentTarget.scrollTop;
      }}
      tabIndex={0}
      role="region"
      aria-label={t('calendar.grid.label')}
      style={{ height: Math.max(MIN_GRID_PX, room) }}
      className="relative touch-pan-y overflow-y-auto rounded-2xl border border-border bg-card focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
    >
      {/* Der Abstand oben und unten hält Platz für „0:00“ */}
      <div ref={hours} style={{ height: 24 * hourPx }} className="relative my-3 grid grid-cols-[3rem_minmax(0,1fr)]">
        <div aria-hidden className="relative text-xs text-muted-foreground tabular-nums">
          {[...HOURS, 24].map((hour) => (
            <span key={hour} style={{ top: hour * hourPx }} className="absolute right-2 -translate-y-1/2">
              {hour % 24}:00
            </span>
          ))}
          {hourPx >= HALF_LABEL_PX
            ? HOURS.map((hour) => (
                <span key={hour} style={{ top: (hour + 0.5) * hourPx }} className="absolute right-2 -translate-y-1/2 text-[11px]">
                  {hour}:30
                </span>
              ))
            : null}
        </div>
        <div data-hours={day} className="relative border-l border-border">
          {/* Tipp auf eine freie Stunde. Für Tastatur und Bildschirmleser gibt es den Knopf „Neuer Termin“. */}
          <div aria-hidden className="absolute inset-0 border-b border-border">
            {HOURS.map((hour) => (
              <button
                key={hour}
                type="button"
                tabIndex={-1}
                disabled={!onCreate}
                data-hour={`${day} ${hour}`}
                onClick={() => onCreate?.(day, hour)}
                style={{ height: hourPx }}
                className="relative block w-full border-t border-border enabled:hover:bg-muted/60"
              >
                {lines.map((minute) => (
                  <span key={minute} style={{ top: `${(minute / 60) * 100}%` }} className="absolute inset-x-0 border-t border-dashed border-border" />
                ))}
              </button>
            ))}
          </div>
          {blocks.map(({ item, start, end, column, columns: count }) => (
            <button
              key={item.key}
              type="button"
              {...(onCreate ? movable(item, day) : {})}
              onClick={() => onOpen(item)}
              title={describeItem(item, day, today)}
              aria-label={describeItem(item, day, today)}
              style={{
                top: (start / 60) * hourPx,
                height: ((end - start) / 60) * hourPx,
                left: `${(column / count) * 100}%`,
                width: `${100 / count}%`,
              }}
              className={cn('absolute px-px text-left focus-visible:z-10 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none', onCreate && movableClass)}
            >
              <span className={cn('flex h-full flex-col overflow-hidden rounded-md border-l-4 bg-card', colorClasses(item.color).border)}>
                <span className={cn('min-h-0 flex-1 px-1.5 py-1', colorClasses(item.color).soft)}>
                  <span className="line-clamp-1 text-sm font-medium hyphens-auto [overflow-wrap:anywhere]">
                    <PrivateMark item={item} />
                    {item.title}
                  </span>
                  <span className="block truncate text-xs text-muted-foreground tabular-nums">{shortWhen(item, day, today)}</span>
                </span>
              </span>
            </button>
          ))}
          {day === today ? (
            <span
              aria-hidden
              style={{ top: ((now.getHours() * 60 + now.getMinutes()) / 60) * hourPx }}
              className="pointer-events-none absolute inset-x-0 z-10 border-t-2 border-destructive before:absolute before:-top-[5px] before:-left-1 before:size-2 before:rounded-full before:bg-destructive"
            />
          ) : null}
        </div>
      </div>
    </div>
  );
}
