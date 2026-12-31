import { useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { Square, SquareDashed, UtensilsCrossed } from 'lucide-react';
import { MoneyIcon, moneyName } from '@/modules/finance/api';
import { t } from '@/shared/i18n';
import { animate, calm } from '@/shared/lib/motion';
import { useIsNarrow } from '@/shared/lib/useMediaQuery';
import { cn } from '@/shared/lib/utils';
import { colorClasses } from '@/shared/ui/colors';
import { holidayLabel } from '@/shared/lib/holidays';
import { monthSizes, snapMonth, stepMonth, titlesIn, type MonthLevel } from '../data/gestures';
import { monthGrid } from '../data/periods';
import { holidayText, NO_TASKS } from './DayExtras';
import { dropClass, movable, movableClass } from './MoveZone';
import { DayBlock, DayDots, DayNumber, dayText, useDays, WeekdayRow, type ViewProps } from './PeriodViews';
import { PrivateMark } from './TimeGrid';
import { useRoom } from './useRoom';

const HANDLE_PX = 36;
/** Rahmen des Monats oben und unten */
const BORDER_PX = 2;

/** Handy: ohne „…“, damit in den schmalen Tagen möglichst viele Buchstaben stehen */
const cut = 'overflow-hidden border-l-2 pl-0.5 whitespace-nowrap';

/**
 * Der Monat mit Griff darunter: eine Woche, klein (Punkte) oder groß (Titel, füllt den Bildschirm). Alle Wochen sind immer
 * da, der Rahmen zeigt nur mehr oder weniger davon; so folgt er beim Ziehen dem Finger.
 */
export function MonthView({
  level,
  onLevel,
  onSelect,
  onPeek,
  ...props
}: ViewProps & {
  level: MonthLevel;
  onLevel: (level: MonthLevel) => void;
  onSelect: (day: string) => void;
  /** Großer Monat: Der Tag öffnet sich als Blatt, darunter ist kein Platz */
  onPeek: (day: string) => void;
}) {
  const { rows, day, today, extras } = props;
  const narrow = useIsNarrow();
  const month = day.slice(0, 7);
  const cells = useMemo(() => monthGrid(`${month}-01`), [month]);
  const weeks = cells.length / 7;
  const chosenWeek = Math.floor(cells.indexOf(day) / 7);
  const byDay = useDays(rows, cells[0]!, cells[cells.length - 1]!);
  const tasksByDay = extras.tasksIn(cells[0]!, cells[cells.length - 1]!);

  const frame = useRef<HTMLDivElement>(null);
  const grid = useRef<HTMLDivElement>(null);
  const room = useRoom(frame);
  const sizes = useMemo(() => monthSizes(weeks, narrow ? 48 : 56, room - HANDLE_PX - BORDER_PX), [weeks, narrow, room]);
  const [titles, setTitles] = useState(0);
  const [dragging, setDragging] = useState(false);
  const height = useRef(0);

  /** Stellt die Höhe ein. Direkt am Element statt über React, sonst hinkte sie dem Finger hinterher. */
  const place = (next: number, smooth: boolean) => {
    if (!frame.current || !grid.current) return;
    const [week, full] = sizes;
    height.current = next;
    const move = smooth && !calm() ? '220ms var(--ease-out-soft)' : '';
    frame.current.style.transition = move && `height ${move}`;
    grid.current.style.transition = move && `height ${move}, transform ${move}`;
    frame.current.style.height = `${next}px`;
    grid.current.style.height = `${Math.max(full, next)}px`;
    // Beim Einklappen rückt die gewählte Woche nach oben
    const folded = Math.max(0, full - next) / Math.max(1, full - week);
    grid.current.style.transform = `translateY(${-chosenWeek * ((full + 1) / weeks) * folded}px)`;
    setTitles(titlesIn(next / weeks, narrow ? 18 : 22));
  };
  const shown = useRef(level);
  useLayoutEffect(() => {
    place(sizes[level], shown.current !== level);
    shown.current = level;
    // place hängt nur an diesen Werten
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sizes, level, chosenWeek, narrow]);

  const big = level === 2;
  const listed = !big || dragging;
  const onlyWeek = level === 0 && !dragging;
  return (
    <div className="flex flex-col">
      <WeekdayRow />
      <div ref={frame} className="box-content overflow-hidden rounded-2xl border border-border bg-border">
        <div ref={grid} className="flex flex-col gap-px">
          {Array.from({ length: weeks }, (_, week) => (
            // Eingeklappte Wochen sind auch für Tastatur und Bildschirmleser weg
            <div key={week} inert={onlyWeek && week !== chosenWeek} className="grid min-h-0 flex-1 grid-cols-7 gap-px">
              {cells.slice(week * 7, week * 7 + 7).map((d) => {
                const items = byDay.get(d) ?? [];
                const tasks = tasksByDay.get(d) ?? NO_TASKS;
                const holiday = extras.holiday(d);
                const money = extras.money(d);
                const dishes = extras.dishes(d);
                const total = items.length + tasks.length + dishes.length + money.length;
                const outside = !onlyWeek && d.slice(0, 7) !== month;
                const selected = !big && d === day;
                const extra = total > titles ? total - titles + 1 : 0;
                const space = extra ? titles - 1 : titles;
                return (
                  <button
                    key={d}
                    type="button"
                    data-day={d}
                    aria-label={dayText(d, items, tasks, holiday, money, dishes)}
                    aria-current={d === today ? 'date' : undefined}
                    aria-pressed={big ? undefined : selected}
                    aria-haspopup={big ? 'dialog' : undefined}
                    onClick={() => (big ? onPeek(d) : onSelect(d))}
                    className={cn(
                      'flex min-h-0 min-w-0 flex-col gap-1 overflow-hidden transition-colors hover:bg-muted focus-visible:z-10 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none focus-visible:ring-inset',
                      titles ? 'items-stretch' : 'items-center',
                      narrow && titles ? 'px-0.5 py-1' : 'p-1',
                      outside ? 'bg-background' : 'bg-card',
                      selected && 'bg-muted ring-2 ring-mod-calendar ring-inset',
                      dropClass,
                    )}
                  >
                    <span className={cn('flex min-w-0 shrink-0 items-center gap-1', narrow && titles && 'justify-center')}>
                      <DayNumber day={d} today={today} muted={outside} holiday={Boolean(holiday)} />
                      {holiday && !narrow && titles ? (
                        <span aria-hidden title={holidayLabel(holiday)} className={cn('truncate text-xs', holidayText)}>
                          {holidayLabel(holiday)}
                        </span>
                      ) : null}
                    </span>
                    {!titles ? (
                      <DayDots items={items} tasks={tasks} money={money} dishes={dishes} />
                    ) : (
                      <span aria-hidden className={cn('flex min-w-0 flex-col gap-0.5 text-left', narrow ? 'text-[11px] leading-4' : 'text-xs')}>
                        {items.slice(0, space).map((item) => (
                          <span key={item.key} {...(big && props.onCreate ? movable(item, d) : {})} className={cn(big && props.onCreate && movableClass, narrow ? cut : 'truncate border-l-3 px-1 py-0.5', 'rounded-sm', colorClasses(item.color).soft, colorClasses(item.color).border)}>
                            <PrivateMark item={item} />
                            {!narrow && item.starts_on === d && item.start_time ? <span className="text-muted-foreground tabular-nums">{item.start_time} </span> : null}
                            {item.title}
                          </span>
                        ))}
                        {tasks.slice(0, Math.max(0, space - items.length)).map((entry) => (
                          <span key={entry.key} className={cn('flex items-center', narrow ? 'gap-0.5' : 'gap-1 px-1 py-0.5', entry.preview && 'text-muted-foreground', entry.overdue && 'text-destructive')}>
                            {entry.preview ? <SquareDashed className="size-3 shrink-0" /> : <Square className="size-3 shrink-0 text-mod-tasks" />}
                            <span className={narrow ? 'overflow-hidden whitespace-nowrap' : 'truncate'}>{entry.task.title}</span>
                          </span>
                        ))}
                        {dishes.slice(0, Math.max(0, space - items.length - tasks.length)).map((line) => (
                          <span key={line.key} className={cn('flex items-center', narrow ? 'gap-0.5' : 'gap-1 px-1 py-0.5')}>
                            <UtensilsCrossed className="size-3 shrink-0 text-mod-recipes" />
                            <span className={narrow ? 'overflow-hidden whitespace-nowrap' : 'truncate'}>{line.title}</span>
                          </span>
                        ))}
                        {money.slice(0, Math.max(0, space - items.length - tasks.length - dishes.length)).map((line) => (
                          <span key={line.key} className={cn('flex items-center', narrow ? 'gap-0.5' : 'gap-1 px-1 py-0.5')}>
                            <MoneyIcon line={line} className="size-3" />
                            <span className={narrow ? 'overflow-hidden whitespace-nowrap' : 'truncate'}>{moneyName(line)}</span>
                          </span>
                        ))}
                        {extra ? <span className="px-1 text-muted-foreground">{narrow ? `+${extra}` : t('calendar.day.more', { count: extra })}</span> : null}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      </div>
      <Handle level={level} onLevel={onLevel} sizes={sizes} height={height} place={place} onDragging={setDragging} />
      {listed ? <ChosenDay {...props} items={byDay.get(day) ?? []} tasks={tasksByDay.get(day) ?? NO_TASKS} /> : null}
    </div>
  );
}

/** Termine des gewählten Tages; beim Wechsel des Tages blenden sie kurz über */
function ChosenDay(props: Parameters<typeof DayBlock>[0]) {
  const element = useRef<HTMLDivElement>(null);
  const before = useRef(props.day);
  useLayoutEffect(() => {
    if (before.current !== props.day && element.current) animate(element.current, [{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], 180);
    before.current = props.day;
  }, [props.day]);
  return (
    <div ref={element} className="pt-1">
      <DayBlock {...props} />
    </div>
  );
}

/** Ziehen ändert die Höhe des Monats. Antippen und Pfeiltasten gehen auch. Nur hier hält der Finger das Rollen der Seite an. */
function Handle({
  level,
  onLevel,
  sizes,
  height,
  place,
  onDragging,
}: {
  level: MonthLevel;
  onLevel: (level: MonthLevel) => void;
  sizes: readonly [number, number, number];
  height: { current: number };
  place: (height: number, smooth: boolean) => void;
  onDragging: (dragging: boolean) => void;
}) {
  const drag = useRef<{ id: number; y: number; height: number; moved: boolean; trail: { y: number; at: number }[] } | null>(null);
  /** Nach dem Ziehen meldet der Browser noch einen Klick */
  const dragged = useRef(false);

  const finish = (next: MonthLevel) => {
    drag.current = null;
    onDragging(false);
    if (next === level) place(sizes[level], true);
    else onLevel(next);
  };
  const onMove = (event: PointerEvent) => {
    const now = drag.current;
    if (now?.id !== event.pointerId) return;
    const distance = event.clientY - now.y;
    if (!now.moved) {
      if (Math.abs(distance) < 5) return;
      now.moved = true;
      dragged.current = true;
      onDragging(true);
    }
    now.trail = [...now.trail.filter((p) => event.timeStamp - p.at < 100), { y: event.clientY, at: event.timeStamp }];
    place(Math.min(sizes[2], Math.max(sizes[0], now.height + distance)), false);
  };
  const onUp = (event: PointerEvent) => {
    const now = drag.current;
    // Ein zweiter Finger zählt nicht
    if (now?.id !== event.pointerId) return;
    if (!now.moved) {
      drag.current = null;
      return;
    }
    const first = now.trail.find((p) => event.timeStamp - p.at < 100);
    const last = now.trail[now.trail.length - 1]!;
    finish(snapMonth(sizes, height.current, first && last.at > first.at ? (last.y - first.y) / (last.at - first.at) : 0));
  };
  const onKey = (event: KeyboardEvent) => {
    const step = event.key === 'ArrowDown' || event.key === 'ArrowRight' ? 1 : event.key === 'ArrowUp' || event.key === 'ArrowLeft' ? -1 : 0;
    if (step) onLevel(stepMonth(level, step));
    else return;
    event.preventDefault();
  };
  return (
    <button
      type="button"
      data-no-swipe
      aria-label={`${t('calendar.handle')}, ${t(`calendar.zoom.${level}`)}`}
      title={t('calendar.handle')}
      onPointerDown={(event) => {
        if (event.button !== 0 || !event.isPrimary) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        dragged.current = false;
        drag.current = { id: event.pointerId, y: event.clientY, height: sizes[level], moved: false, trail: [] };
      }}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={(event) => {
        if (drag.current?.id !== event.pointerId) return;
        if (drag.current.moved) finish(level);
        drag.current = null;
      }}
      onClick={(event) => {
        // detail 0 = Tastatur oder Bildschirmleser
        if (!dragged.current || event.detail === 0) onLevel(level === 1 ? 0 : 1);
        dragged.current = false;
      }}
      onKeyDown={onKey}
      style={{ height: HANDLE_PX }}
      // Trifft sich besser, als er aussieht: Die Fläche reicht 8 px weiter nach unten
      className="group relative flex w-full shrink-0 cursor-ns-resize touch-none items-center justify-center rounded-lg select-none after:absolute after:inset-x-0 after:top-0 after:-bottom-2 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
    >
      <span aria-hidden className="h-1.5 w-12 rounded-full bg-muted-foreground/45 transition-colors group-hover:bg-muted-foreground/70 group-active:bg-mod-calendar" />
    </button>
  );
}
