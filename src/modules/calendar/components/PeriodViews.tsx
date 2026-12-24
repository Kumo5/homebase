import { useMemo, type RefObject } from 'react';
import { Plus, Square, SquareDashed } from 'lucide-react';
import type { HouseholdMember } from '@/shared/household/households';
import { LOCALE, t } from '@/shared/i18n';
import { dayLabel, toDate } from '@/shared/lib/days';
import { useIsPhone } from '@/shared/lib/useMediaQuery';
import { cn } from '@/shared/lib/utils';
import { WEEKDAYS } from '@/shared/recurrence/recurrence';
import { Button } from '@/shared/ui/button';
import { colorClasses } from '@/shared/ui/colors';
import type { CalendarRows, Occurrence } from '../data/occurrences';
import type { MonthLevel } from '../data/gestures';
import { dayLayout, eventsByDay, monthGrid, periodOf, weekDays, weekStart, yearMonths } from '../data/periods';
import type { TaskEntry } from '@/modules/tasks/api';
import { holidayLabel, type Holiday } from '@/shared/lib/holidays';
import { AgendaItem } from './AgendaItem';
import { HolidayName, holidayText, NO_TASKS, TaskRows, type DayExtras } from './DayExtras';
import { fullDay } from './describe';
import { PrivateMark, TimeGrid } from './TimeGrid';

export type ViewProps = {
  rows: CalendarRows;
  /** gewählter Tag */
  day: string;
  today: string;
  /** leer, wenn man allein im Haushalt ist */
  members: readonly HouseholdMember[];
  onOpen: (item: Occurrence) => void;
  /** wechselt in die Tagesansicht */
  onOpenDay: (day: string) => void;
  /** fehlt bei Gästen */
  onCreate?: (day: string, hour?: number) => void;
  extras: DayExtras;
};

/** Zeitleiste: Höhe einer Stunde und wo die Finger beim Strecken liegen */
export type GridSize = { hourPx: number; anchor: RefObject<number | null> };

function useDays(rows: CalendarRows, from: string, to: string) {
  return useMemo(() => eventsByDay(rows, from, to), [rows, from, to]);
}

/** Karte eines Tages: Termine, darunter Aufgaben */
export function DayList({
  items,
  tasks,
  day,
  today,
  members,
  onOpen,
  extras,
}: Pick<ViewProps, 'day' | 'today' | 'members' | 'onOpen' | 'extras'> & { items: readonly Occurrence[]; tasks: readonly TaskEntry[] }) {
  if (!items.length && !tasks.length) return null;
  return (
    <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">
      {items.map((item) => (
        <AgendaItem key={item.key} item={item} day={day} today={today} members={members} onOpen={onOpen} />
      ))}
      <TaskRows entries={tasks} today={today} showAssignee={members.length > 0} extras={extras} />
    </ul>
  );
}

export function DayView({ rows, day, today, members, onOpen, onCreate, extras, hourPx, anchor }: ViewProps & GridSize) {
  const holiday = extras.holiday(day);
  const tasks = extras.tasksIn(day, day).get(day) ?? NO_TASKS;
  const byDay = useDays(rows, day, day);
  const days = useMemo(() => [day], [day]);
  const { allDay } = useMemo(() => dayLayout(byDay.get(day) ?? [], day), [byDay, day]);
  return (
    <div className="flex flex-col gap-3">
      {holiday ? <HolidayName holiday={holiday} className="px-1" /> : null}
      <DayList items={allDay} tasks={tasks} day={day} today={today} members={members} onOpen={onOpen} extras={extras} />
      <TimeGrid days={days} byDay={byDay} today={today} onOpen={onOpen} onCreate={onCreate} hourPx={hourPx} anchor={anchor} />
    </div>
  );
}

export function WeekView({ hourPx, anchor, ...props }: ViewProps & GridSize) {
  const { rows, day, today, onOpen, onOpenDay, onCreate, extras } = props;
  const monday = periodOf('woche', day).from;
  const days = useMemo(() => weekDays(monday), [monday]);
  const byDay = useDays(rows, days[0]!, days[6]!);
  const tasks = extras.tasksIn(days[0]!, days[6]!);
  // Sieben Spalten wären auf dem Handy zu schmal
  if (!useIsPhone()) return <TimeGrid days={days} byDay={byDay} today={today} onOpen={onOpen} onOpenDay={onOpenDay} onCreate={onCreate} header={{ tasks, extras }} hourPx={hourPx} anchor={anchor} />;
  return (
    <div className="flex flex-col gap-3">
      {days.map((d) => (
        <DayBlock key={d} {...props} day={d} items={byDay.get(d) ?? []} tasks={tasks.get(d) ?? NO_TASKS} />
      ))}
    </div>
  );
}

/** Ein Tag als Überschrift (öffnet ihn) mit seinen Terminen */
function DayBlock({
  items,
  tasks,
  ...props
}: Pick<ViewProps, 'day' | 'today' | 'members' | 'onOpen' | 'onOpenDay' | 'onCreate' | 'extras'> & { items: readonly Occurrence[]; tasks: readonly TaskEntry[] }) {
  const { day, today, onOpenDay, onCreate } = props;
  const holiday = props.extras.holiday(day);
  const empty = !items.length && !tasks.length;
  return (
    <section aria-label={fullDay(day)} className="flex flex-col gap-1">
      <div className="flex min-h-11 items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => onOpenDay(day)}
          aria-label={t('calendar.day.open', { day: fullDay(day) })}
          className={cn(
            'min-h-11 rounded-lg px-1 text-left text-sm font-semibold focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none',
            day === today ? 'text-mod-calendar' : 'text-muted-foreground',
          )}
        >
          {dayLabel(day, today)}
        </button>
        <span className="min-w-0 flex-1 text-sm text-muted-foreground">
          {holiday ? <HolidayName holiday={holiday} /> : empty ? t('calendar.day.nothing') : null}
        </span>
        {onCreate ? (
          <Button variant="ghost" size="icon" className="text-muted-foreground" onClick={() => onCreate(day)} aria-label={t('calendar.day.new', { day: fullDay(day) })}>
            <Plus />
          </Button>
        ) : null}
      </div>
      <DayList {...props} items={items} tasks={tasks} />
    </section>
  );
}

/** Für Bildschirmleser: „Donnerstag, 24. Dezember 2026, Termine: Chor, Urlaub“ */
function dayText(day: string, items: readonly Occurrence[], tasks: readonly TaskEntry[], holiday: Holiday | null): string {
  let text = fullDay(day);
  if (holiday) text = t('calendar.day.withHoliday', { day: text, name: holidayLabel(holiday) });
  if (items.length) text = t('calendar.day.with', { day: text, titles: items.map((i) => i.title).join(', ') });
  if (tasks.length) text = t('calendar.day.withTasks', { day: text, titles: tasks.map((e) => e.task.title).join(', ') });
  return text;
}

const WeekdayRow = () => (
  <div aria-hidden className="grid grid-cols-7 text-center text-xs font-medium text-muted-foreground">
    {WEEKDAYS.map((d) => (
      <span key={d} className="py-1">
        {t(`weekday.short.${d}`)}
      </span>
    ))}
  </div>
);

const MONTH_DOTS = 3;
/** Je Stufe (data/gestures.ts): so viele Titel stehen in einem Tag (0 = Punkte) und so hoch ist er */
const PHONE_LEVELS = [
  { titles: 0, height: 'min-h-12' },
  { titles: 0, height: 'min-h-12' },
  { titles: 2, height: 'min-h-20' },
  { titles: 5, height: 'min-h-36' },
] as const;
const WIDE_LEVELS = [
  { titles: Infinity, height: 'min-h-60' },
  { titles: 0, height: 'min-h-16' },
  { titles: 3, height: 'min-h-28' },
  { titles: 8, height: 'min-h-56' },
] as const;

export function MonthView({ onSelect, level, ...props }: ViewProps & { onSelect: (day: string) => void; level: MonthLevel }) {
  const { rows, day, today, onOpenDay, extras } = props;
  const phone = useIsPhone();
  const month = day.slice(0, 7);
  const oneWeek = level === 0;
  const { titles, height } = (phone ? PHONE_LEVELS : WIDE_LEVELS)[level];
  /** Handy, eine Woche oder klein: Der gewählte Tag steht darunter. Größer läge er weit unten, dann öffnet der Tipp den Tag. */
  const listed = phone && level < 2;
  const first = oneWeek ? weekStart(day) : `${month}-01`;
  const cells = useMemo(() => (oneWeek ? weekDays(first) : monthGrid(first)), [oneWeek, first]);
  const byDay = useDays(rows, cells[0]!, cells[cells.length - 1]!);
  const tasksByDay = extras.tasksIn(cells[0]!, cells[cells.length - 1]!);
  return (
    <div className="flex flex-col gap-4">
      <div>
        <WeekdayRow />
        <div className="grid grid-cols-7 gap-px overflow-hidden rounded-2xl border border-border bg-border">
          {cells.map((d) => {
            const items = byDay.get(d) ?? [];
            const tasks = tasksByDay.get(d) ?? NO_TASKS;
            const holiday = extras.holiday(d);
            const total = items.length + tasks.length;
            const outside = !oneWeek && d.slice(0, 7) !== month;
            const selected = listed && d === day;
            const extra = total > titles ? total - titles + 1 : 0;
            const room = extra ? titles - 1 : titles;
            return (
              <button
                key={d}
                type="button"
                data-day={d}
                aria-label={dayText(d, items, tasks, holiday)}
                aria-current={d === today ? 'date' : undefined}
                aria-pressed={listed ? selected : undefined}
                onClick={() => (listed ? onSelect(d) : onOpenDay(d))}
                className={cn(
                  'flex min-w-0 flex-col gap-1 transition-colors hover:bg-muted focus-visible:z-10 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none focus-visible:ring-inset',
                  height,
                  titles ? 'items-stretch' : 'items-center',
                  phone && titles ? 'px-0.5 py-1' : 'p-1',
                  outside ? 'bg-background' : 'bg-card',
                  selected && 'bg-muted ring-2 ring-mod-calendar ring-inset',
                )}
              >
                <span className={cn('flex min-w-0 items-center gap-1', phone && titles && 'justify-center')}>
                  <DayNumber day={d} today={today} muted={outside} holiday={Boolean(holiday)} />
                  {holiday && !phone && titles ? (
                    <span aria-hidden title={holidayLabel(holiday)} className={cn('truncate text-xs', holidayText)}>
                      {holidayLabel(holiday)}
                    </span>
                  ) : null}
                </span>
                {!titles ? (
                  <span aria-hidden className="flex h-1.5 gap-0.5">
                    {items.slice(0, MONTH_DOTS).map((item) => (
                      <span key={item.key} className={cn('size-1.5 rounded-full', colorClasses(item.color).swatch)} />
                    ))}
                    {/* Aufgaben: hohler Punkt */}
                    {tasks.slice(0, Math.max(0, MONTH_DOTS - items.length)).map((entry) => (
                      <span key={entry.key} className="size-1.5 rounded-full border border-mod-tasks" />
                    ))}
                  </span>
                ) : (
                  <span aria-hidden className={cn('flex min-w-0 flex-col gap-0.5 text-left', phone ? 'text-[11px] leading-4' : 'text-xs')}>
                    {items.slice(0, room).map((item) => (
                      <span key={item.key} className={cn(phone ? cut : 'truncate border-l-3 px-1 py-0.5', 'rounded-sm', colorClasses(item.color).soft, colorClasses(item.color).border)}>
                        <PrivateMark item={item} />
                        {!phone && item.starts_on === d && item.start_time ? <span className="text-muted-foreground tabular-nums">{item.start_time} </span> : null}
                        {item.title}
                      </span>
                    ))}
                    {tasks.slice(0, Math.max(0, room - items.length)).map((entry) => (
                      <span key={entry.key} className={cn('flex items-center', phone ? 'gap-0.5' : 'gap-1 px-1 py-0.5', entry.preview && 'text-muted-foreground', entry.overdue && 'text-destructive')}>
                        {entry.preview ? <SquareDashed className="size-3 shrink-0" /> : <Square className="size-3 shrink-0 text-mod-tasks" />}
                        <span className={phone ? 'overflow-hidden whitespace-nowrap' : 'truncate'}>{entry.task.title}</span>
                      </span>
                    ))}
                    {extra ? <span className="px-1 text-muted-foreground">{phone ? `+${extra}` : t('calendar.day.more', { count: extra })}</span> : null}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>
      {listed ? (
        <DayBlock {...props} items={byDay.get(day) ?? []} tasks={tasksByDay.get(day) ?? NO_TASKS} />
      ) : null}
    </div>
  );
}

/** Handy: ohne „…“, damit in den schmalen Tagen möglichst viele Buchstaben stehen */
const cut = 'overflow-hidden border-l-2 pl-0.5 whitespace-nowrap';

function DayNumber({ day, today, muted, holiday }: { day: string; today: string; muted: boolean; holiday: boolean }) {
  return (
    <span
      className={cn(
        'flex size-6 shrink-0 items-center justify-center rounded-full text-sm tabular-nums',
        day === today
          ? cn('bg-mod-calendar font-semibold text-on-accent', holiday && 'ring-2 ring-prio-rot ring-offset-1 ring-offset-card')
          : holiday ? cn('font-semibold', holidayText) : muted && 'text-muted-foreground',
      )}
    >
      {Number(day.slice(8))}
    </span>
  );
}

const monthName = new Intl.DateTimeFormat(LOCALE, { month: 'long' });

/** Zwölf kleine Monate. Tage mit Terminen sind getönt und fett, Feiertage rot (Aufgaben nicht, sonst wäre fast alles markiert); Tipp öffnet den Tag, Tipp auf den Namen den Monat. */
export function YearView({ rows, day, today, onOpenDay, onOpenMonth, extras }: Pick<ViewProps, 'rows' | 'day' | 'today' | 'onOpenDay' | 'extras'> & { onOpenMonth: (day: string) => void }) {
  const year = day.slice(0, 4);
  const months = useMemo(() => yearMonths(`${year}-01-01`), [year]);
  const byDay = useDays(rows, `${year}-01-01`, `${year}-12-31`);
  return (
    <div className="grid grid-cols-2 gap-x-3 gap-y-5 sm:grid-cols-3 md:gap-x-6 xl:grid-cols-4">
      {months.map((first) => {
        const name = monthName.format(toDate(first));
        return (
          <section key={first} aria-label={`${name} ${year}`} className="min-w-0">
            <button
              type="button"
              onClick={() => onOpenMonth(first)}
              aria-label={t('calendar.month.open', { month: `${name} ${year}` })}
              className="min-h-11 w-full rounded-lg px-1 text-left font-semibold hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
            >
              {name}
            </button>
            <div className="grid grid-cols-7">
              {monthGrid(first).map((d) => {
                if (d.slice(0, 7) !== first.slice(0, 7)) return <span key={d} />;
                const items = byDay.get(d) ?? [];
                const holiday = extras.holiday(d);
                return (
                  <button
                    key={d}
                    type="button"
                    data-day={d}
                    // Mit der Tastatur nur über Tage mit Terminen, sonst wären es 365 Schritte
                    tabIndex={items.length || holiday || d === today ? 0 : -1}
                    aria-label={dayText(d, items, NO_TASKS, holiday)}
                    aria-current={d === today ? 'date' : undefined}
                    onClick={() => onOpenDay(d)}
                    className="flex h-8 min-w-0 items-center justify-center focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
                  >
                    <span
                      className={cn(
                        'flex size-[22px] items-center justify-center rounded-full text-xs tabular-nums md:size-7',
                        items.length ? 'bg-mod-calendar/25 font-bold' : !holiday && 'text-muted-foreground',
                        holiday && cn('font-bold', holidayText),
                        d === today && 'ring-2 ring-mod-calendar',
                      )}
                    >
                      {Number(d.slice(8))}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
        );
      })}
    </div>
  );
}
