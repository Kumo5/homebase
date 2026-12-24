import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { Lock } from 'lucide-react';
import { LOCALE, t } from '@/shared/i18n';
import { toDate } from '@/shared/lib/days';
import { cn } from '@/shared/lib/utils';
import { colorClasses } from '@/shared/ui/colors';
import type { Occurrence } from '../data/occurrences';
import { keepTime } from '../data/gestures';
import { dayLayout, firstHour } from '../data/periods';
import type { TaskEntry } from '@/modules/tasks/api';
import { holidayLabel } from '@/shared/lib/holidays';
import { HolidayName, NO_TASKS, TaskChip, type DayExtras } from './DayExtras';
import { fullDay, shortWhen } from './describe';

/** So hoch ist ein Kästchen mindestens, damit man es gut trifft */
const MIN_BLOCK_PX = 44;
const HOURS = Array.from({ length: 24 }, (_, hour) => hour);
/** so viele ganztägige Einträge und Aufgaben zeigt eine Spalte der Woche, der Rest steht in der Tagesansicht */
const MAX_ALL_DAY = 3;
/** Niedrigere Kästchen der Woche zeigen nur den Titel, die Uhrzeit passt nicht mehr hinein */
const WEEK_TIME_PX = 60;

function useNow(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  return now;
}

/** Für Bildschirmleser und als Hinweis beim Überfahren: Titel, Tag und Uhrzeit, in schmalen Spalten steht nur der Titel */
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

/** Zeitleiste von 0 bis 24 Uhr für einen Tag oder die sieben Tage einer Woche */
export function TimeGrid({
  days,
  byDay,
  today,
  onOpen,
  onOpenDay,
  onCreate,
  header,
  hourPx,
  anchor,
}: {
  days: readonly string[];
  byDay: ReadonlyMap<string, Occurrence[]>;
  today: string;
  onOpen: (item: Occurrence) => void;
  /** nur in der Woche: Tipp auf den Kopf einer Spalte */
  onOpenDay?: (day: string) => void;
  /** fehlt bei Gästen */
  onCreate?: (day: string, hour: number) => void;
  /** nur in der Woche: Aufgaben und Feiertage im Kopf der Spalten */
  header?: { tasks: ReadonlyMap<string, readonly TaskEntry[]>; extras: DayExtras };
  /** Höhe einer Stunde */
  hourPx: number;
  /** Mitte der zwei Finger am Bildschirm; null = mit den Knöpfen gezoomt */
  anchor: RefObject<number | null>;
}) {
  const now = useNow();
  const scroller = useRef<HTMLDivElement>(null);
  const columns = useMemo(() => days.map((day) => ({ day, ...dayLayout(byDay.get(day) ?? [], day, (MIN_BLOCK_PX / hourPx) * 60) })), [days, byDay, hourPx]);
  const hours = useRef<HTMLDivElement>(null);
  const shownPx = useRef(hourPx);
  /** Rollstelle vor dem Verkleinern: Danach hat der Browser sie am Tagesende schon gekürzt */
  const scrolled = useRef(0);
  const scrollTo = (view: HTMLElement, top: number) => {
    view.scrollTop = top;
    scrolled.current = view.scrollTop;
  };
  const week = days.length > 1;
  const period = days[0]!;

  // Nur beim Wechsel des Zeitraums rollen, nicht bei jeder Änderung eines Termins
  const latest = useRef(columns);
  latest.current = columns;
  useLayoutEffect(() => {
    const hour = firstHour(latest.current.flatMap((c) => c.blocks), latest.current.some((c) => c.day === today) ? new Date() : null);
    if (scroller.current) scrollTo(scroller.current, hour * shownPx.current);
  }, [period, today]);

  // Beim Strecken bleibt die Uhrzeit unter den Fingern (sonst in der Mitte) stehen
  useLayoutEffect(() => {
    const before = shownPx.current;
    const view = scroller.current;
    if (!view || !hours.current || before === hourPx) return;
    shownPx.current = hourPx;
    const head = hours.current.offsetTop;
    const y = anchor.current === null ? (view.clientHeight - head) / 2 : anchor.current - view.getBoundingClientRect().top - head;
    scrollTo(view, keepTime(scrolled.current, Math.max(0, y), before, hourPx));
  }, [hourPx, anchor]);

  const grid = { gridTemplateColumns: `3rem repeat(${days.length}, minmax(0, 1fr))` };
  return (
    <div
      ref={scroller}
      onScroll={(event) => {
        scrolled.current = event.currentTarget.scrollTop;
      }}
      tabIndex={0}
      role="region"
      aria-label={t('calendar.grid.label')}
      className="relative max-h-[max(24rem,calc(100dvh-22rem))] touch-pan-y overflow-y-auto rounded-2xl border border-border bg-card focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none md:max-h-[max(24rem,calc(100dvh-17rem))]"
    >
      {week ? (
        <div style={grid} className="sticky top-0 z-20 grid border-b border-border bg-card">
          <span aria-hidden />
          {columns.map(({ day, allDay }) => {
            const tasks = header?.tasks.get(day) ?? NO_TASKS;
            const holiday = header?.extras.holiday(day);
            const total = allDay.length + tasks.length;
            const room = total > MAX_ALL_DAY ? MAX_ALL_DAY - 1 : MAX_ALL_DAY;
            return (
              <div key={day} className="flex min-w-0 flex-col gap-1 border-l border-border p-1">
                <button
                  type="button"
                  onClick={() => onOpenDay?.(day)}
                  aria-label={t('calendar.day.open', { day: fullDay(day) })}
                  aria-current={day === today ? 'date' : undefined}
                  className={cn(
                    'min-h-11 rounded-lg text-sm transition-colors hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none',
                    day === today ? 'bg-mod-calendar font-semibold text-on-accent hover:bg-mod-calendar' : 'text-muted-foreground',
                  )}
                >
                  {new Intl.DateTimeFormat(LOCALE, { weekday: 'short', day: 'numeric' }).format(toDate(day))}
                </button>
                {holiday ? (
                  <span title={holidayLabel(holiday)} className="px-1 text-center">
                    <HolidayName holiday={holiday} className="line-clamp-2 text-xs hyphens-auto" />
                  </span>
                ) : null}
                {allDay.slice(0, room).map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => onOpen(item)}
                    title={describeItem(item, day, today)}
                    aria-label={describeItem(item, day, today)}
                    className={cn(
                      'min-h-11 rounded-md border-l-4 px-1.5 py-1 text-left text-xs font-medium focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none',
                      colorClasses(item.color).soft,
                      colorClasses(item.color).border,
                    )}
                  >
                    <span className="line-clamp-2 hyphens-auto [overflow-wrap:anywhere]">
                      <PrivateMark item={item} />
                      {item.title}
                    </span>
                  </button>
                ))}
                {header ? tasks.slice(0, Math.max(0, room - allDay.length)).map((entry) => <TaskChip key={entry.key} entry={entry} extras={header.extras} />) : null}
                {total > room ? (
                  <button
                    type="button"
                    onClick={() => onOpenDay?.(day)}
                    className="min-h-11 rounded-md text-xs font-medium text-muted-foreground hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
                  >
                    {t('calendar.day.more', { count: total - room })}
                  </button>
                ) : null}
              </div>
            );
          })}
        </div>
      ) : null}
      <div ref={hours} style={{ ...grid, height: 24 * hourPx }} className="relative grid">
        <div aria-hidden className="relative">
          {HOURS.slice(1).map((hour) => (
            <span
              key={hour}
              style={{ top: hour * hourPx }}
              className="absolute right-2 -translate-y-1/2 text-xs text-muted-foreground tabular-nums"
            >
              {hour}:00
            </span>
          ))}
        </div>
        {columns.map(({ day, blocks }) => (
          <div key={day} className="relative border-l border-border">
            {/* Tipp auf eine freie Stunde. Für Tastatur und Bildschirmleser gibt es den Knopf „Neuer Termin“. */}
            <div aria-hidden className="absolute inset-0">
              {HOURS.map((hour) => (
                <button
                  key={hour}
                  type="button"
                  tabIndex={-1}
                  disabled={!onCreate}
                  data-hour={`${day} ${hour}`}
                  onClick={() => onCreate?.(day, hour)}
                  style={{ height: hourPx }}
                  className={cn('block w-full enabled:hover:bg-muted/60', hour > 0 && 'border-t border-border')}
                />
              ))}
            </div>
            {blocks.map(({ item, start, end, column, columns: count }) => (
              <button
                key={item.key}
                type="button"
                onClick={() => onOpen(item)}
                title={describeItem(item, day, today)}
                aria-label={describeItem(item, day, today)}
                style={{
                  top: (start / 60) * hourPx,
                  height: ((end - start) / 60) * hourPx,
                  left: `${(column / count) * 100}%`,
                  width: `${100 / count}%`,
                }}
                className="absolute px-px text-left focus-visible:z-10 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
              >
                <span className={cn('flex h-full flex-col overflow-hidden rounded-md border-l-4 bg-card', colorClasses(item.color).border)}>
                  <span className={cn('min-h-0 flex-1 px-1.5 py-1', colorClasses(item.color).soft)}>
                    <span className={cn('font-medium hyphens-auto [overflow-wrap:anywhere]', week ? 'line-clamp-2 text-xs' : 'line-clamp-1 text-sm')}>
                      <PrivateMark item={item} />
                      {item.title}
                    </span>
                    {week && ((end - start) / 60) * hourPx < WEEK_TIME_PX ? null : (
                      <span className="block truncate text-xs text-muted-foreground tabular-nums">{shortWhen(item, day, today)}</span>
                    )}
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
        ))}
      </div>
    </div>
  );
}
