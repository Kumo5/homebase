import { useMemo } from 'react';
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
import { dayLayout, eventsByDay, monthGrid, periodOf, weekDays, yearMonths } from '../data/periods';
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

export function DayView({ rows, day, today, members, onOpen, onCreate, extras }: ViewProps) {
  const holiday = extras.holiday(day);
  const tasks = extras.tasksIn(day, day).get(day) ?? NO_TASKS;
  const byDay = useDays(rows, day, day);
  const days = useMemo(() => [day], [day]);
  const { allDay } = useMemo(() => dayLayout(byDay.get(day) ?? [], day), [byDay, day]);
  return (
    <div className="flex flex-col gap-3">
      {holiday ? <HolidayName holiday={holiday} className="px-1" /> : null}
      <DayList items={allDay} tasks={tasks} day={day} today={today} members={members} onOpen={onOpen} extras={extras} />
      <TimeGrid days={days} byDay={byDay} today={today} onOpen={onOpen} onCreate={onCreate} />
    </div>
  );
}

export function WeekView(props: ViewProps) {
  const { rows, day, today, onOpen, onOpenDay, onCreate, extras } = props;
  const monday = periodOf('woche', day).from;
  const days = useMemo(() => weekDays(monday), [monday]);
  const byDay = useDays(rows, days[0]!, days[6]!);
  const tasks = extras.tasksIn(days[0]!, days[6]!);
  // Sieben Spalten wären auf dem Handy zu schmal
  if (!useIsPhone()) return <TimeGrid days={days} byDay={byDay} today={today} onOpen={onOpen} onOpenDay={onOpenDay} onCreate={onCreate} header={{ tasks, extras }} />;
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

const MONTH_TITLES = 3;
const MONTH_DOTS = 3;

export function MonthView({ onSelect, ...props }: ViewProps & { onSelect: (day: string) => void }) {
  const { rows, day, today, onOpenDay, extras } = props;
  const phone = useIsPhone();
  const month = day.slice(0, 7);
  const cells = useMemo(() => monthGrid(`${month}-01`), [month]);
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
            const selected = phone && d === day;
            const extra = total > MONTH_TITLES ? total - MONTH_TITLES + 1 : 0;
            const room = extra ? MONTH_TITLES - 1 : MONTH_TITLES;
            return (
              <button
                key={d}
                type="button"
                data-day={d}
                aria-label={dayText(d, items, tasks, holiday)}
                aria-current={d === today ? 'date' : undefined}
                aria-pressed={phone ? selected : undefined}
                // Handy: zeigt die Termine des Tages darunter. Größer: öffnet den Tag
                onClick={() => (phone ? onSelect(d) : onOpenDay(d))}
                className={cn(
                  'flex min-h-12 min-w-0 flex-col items-center gap-1 p-1 transition-colors hover:bg-muted focus-visible:z-10 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none focus-visible:ring-inset md:min-h-28 md:items-stretch',
                  d.slice(0, 7) === month ? 'bg-card' : 'bg-background',
                  selected && 'bg-muted ring-2 ring-mod-calendar ring-inset',
                )}
              >
                <span className="flex min-w-0 items-center gap-1">
                  <DayNumber day={d} today={today} muted={d.slice(0, 7) !== month} holiday={Boolean(holiday)} />
                  {holiday && !phone ? (
                    <span aria-hidden title={holidayLabel(holiday)} className={cn('truncate text-xs', holidayText)}>
                      {holidayLabel(holiday)}
                    </span>
                  ) : null}
                </span>
                {phone ? (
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
                  <span aria-hidden className="flex min-w-0 flex-col gap-0.5 text-left text-xs">
                    {items.slice(0, room).map((item) => (
                      <span key={item.key} className={cn('truncate rounded-sm border-l-3 px-1 py-0.5', colorClasses(item.color).soft, colorClasses(item.color).border)}>
                        <PrivateMark item={item} />
                        {item.starts_on === d && item.start_time ? <span className="text-muted-foreground tabular-nums">{item.start_time} </span> : null}
                        {item.title}
                      </span>
                    ))}
                    {tasks.slice(0, Math.max(0, room - items.length)).map((entry) => (
                      <span key={entry.key} className={cn('flex items-center gap-1 px-1 py-0.5', entry.preview && 'text-muted-foreground', entry.overdue && 'text-destructive')}>
                        {entry.preview ? <SquareDashed className="size-3 shrink-0" /> : <Square className="size-3 shrink-0 text-mod-tasks" />}
                        <span className="truncate">{entry.task.title}</span>
                      </span>
                    ))}
                    {extra ? <span className="px-1 text-muted-foreground">{t('calendar.day.more', { count: extra })}</span> : null}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>
      {phone ? (
        <DayBlock {...props} items={byDay.get(day) ?? []} tasks={tasksByDay.get(day) ?? NO_TASKS} />
      ) : null}
    </div>
  );
}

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
