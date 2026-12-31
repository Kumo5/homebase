import { useMemo, type RefObject } from 'react';
import { Plus } from 'lucide-react';
import type { HouseholdMember } from '@/shared/household/households';
import { LOCALE, t } from '@/shared/i18n';
import { dayLabel, toDate } from '@/shared/lib/days';
import { cn } from '@/shared/lib/utils';
import { WEEKDAYS } from '@/shared/recurrence/recurrence';
import { Button } from '@/shared/ui/button';
import { colorClasses } from '@/shared/ui/colors';
import type { CalendarRows, Occurrence } from '../data/occurrences';
import { dayLayout, eventsByDay, monthGrid, weekDays, weekStart, yearMonths } from '../data/periods';
import { moneyName, type MoneyLine } from '@/modules/finance/api';
import type { DishLine } from '@/modules/recipes/api';
import type { TaskEntry } from '@/modules/tasks/api';
import { holidayLabel, type Holiday } from '@/shared/lib/holidays';
import { AgendaItem } from './AgendaItem';
import { DishRows, HolidayName, holidayText, MoneyRows, NO_TASKS, TaskRows, type DayExtras } from './DayExtras';
import { fullDay } from './describe';
import { dropClass } from './MoveZone';
import { TimeGrid } from './TimeGrid';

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

export function useDays(rows: CalendarRows, from: string, to: string) {
  return useMemo(() => eventsByDay(rows, from, to), [rows, from, to]);
}

/** Karte eines Tages: Termine, darunter Aufgaben, Gerichte, Abbuchungen und Fristen */
export function DayList({
  items,
  tasks,
  day,
  today,
  members,
  onOpen,
  extras,
  canMove,
}: Pick<ViewProps, 'day' | 'today' | 'members' | 'onOpen' | 'extras'> & { items: readonly Occurrence[]; tasks: readonly TaskEntry[]; canMove?: boolean }) {
  if (!items.length && !tasks.length && !extras.money(day).length && !extras.dishes(day).length) return null;
  return (
    <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">
      {items.map((item) => (
        <AgendaItem key={item.key} item={item} day={day} today={today} members={members} onOpen={onOpen} canMove={canMove} />
      ))}
      <TaskRows entries={tasks} today={today} showAssignee={members.length > 0} extras={extras} />
      <DishRows day={day} extras={extras} />
      <MoneyRows day={day} extras={extras} />
    </ul>
  );
}

const NO_ITEMS: readonly Occurrence[] = [];

export function DayView({ rows, day, today, members, onOpen, onCreate, extras, hourPx, anchor, inWeek }: ViewProps & GridSize & { /** darüber steht die Wochenleiste, dorthin lässt sich auch Ganztägiges ziehen */ inWeek: boolean }) {
  const holiday = extras.holiday(day);
  const tasks = extras.tasksIn(day, day).get(day) ?? NO_TASKS;
  const byDay = useDays(rows, day, day);
  const { allDay } = useMemo(() => dayLayout(byDay.get(day) ?? [], day), [byDay, day]);
  return (
    <div className="flex flex-col gap-3">
      {holiday ? <HolidayName holiday={holiday} className="px-1" /> : null}
      <DayList items={allDay} tasks={tasks} day={day} today={today} members={members} onOpen={onOpen} extras={extras} canMove={inWeek && Boolean(onCreate)} />
      <TimeGrid day={day} items={byDay.get(day) ?? NO_ITEMS} today={today} onOpen={onOpen} onCreate={onCreate} hourPx={hourPx} anchor={anchor} />
    </div>
  );
}

/** Die sieben Tage der Woche nebeneinander, darüber steht der Wochentag. Ein Tipp zeigt den Tag darunter. */
export function WeekStrip({ rows, day, today, extras, onSelect }: Pick<ViewProps, 'rows' | 'day' | 'today' | 'extras'> & { onSelect: (day: string) => void }) {
  const monday = weekStart(day);
  const days = useMemo(() => weekDays(monday), [monday]);
  const byDay = useDays(rows, days[0]!, days[6]!);
  const tasksByDay = extras.tasksIn(days[0]!, days[6]!);
  return (
    <div>
      <WeekdayRow />
      <div role="group" aria-label={t('calendar.week.days')} className="grid grid-cols-7">
        {days.map((d) => {
          const items = byDay.get(d) ?? [];
          const tasks = tasksByDay.get(d) ?? NO_TASKS;
          const holiday = extras.holiday(d);
          const money = extras.money(d);
          const dishes = extras.dishes(d);
          return (
            <button
              key={d}
              type="button"
              data-day={d}
              aria-label={dayText(d, items, tasks, holiday, money, dishes)}
              aria-current={d === today ? 'date' : undefined}
              aria-pressed={d === day}
              onClick={() => onSelect(d)}
              className={cn(
                'flex min-h-12 min-w-0 flex-col items-center gap-1 rounded-xl py-1.5 transition-colors hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none',
                d === day && 'bg-card ring-2 ring-mod-calendar ring-inset hover:bg-card',
                dropClass,
              )}
            >
              <DayNumber day={d} today={today} muted={false} holiday={Boolean(holiday)} />
              <DayDots items={items} tasks={tasks} money={money} dishes={dishes} />
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** Ein Tag als Überschrift (öffnet ihn) mit seinen Terminen */
export function DayBlock({
  items,
  tasks,
  headClassName,
  ...props
}: Pick<ViewProps, 'day' | 'today' | 'members' | 'onOpen' | 'onOpenDay' | 'onCreate' | 'extras'> & { items: readonly Occurrence[]; tasks: readonly TaskEntry[]; headClassName?: string }) {
  const { day, today, onOpenDay, onCreate } = props;
  const holiday = props.extras.holiday(day);
  const empty = !items.length && !tasks.length && !props.extras.money(day).length && !props.extras.dishes(day).length;
  return (
    <section aria-label={fullDay(day)} className="flex flex-col gap-1">
      <div className={cn('flex min-h-11 items-center justify-between gap-2', headClassName)}>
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
export function dayText(day: string, items: readonly Occurrence[], tasks: readonly TaskEntry[], holiday: Holiday | null, money: readonly MoneyLine[], dishes: readonly DishLine[]): string {
  let text = fullDay(day);
  if (holiday) text = t('calendar.day.withHoliday', { day: text, name: holidayLabel(holiday) });
  if (items.length) text = t('calendar.day.with', { day: text, titles: items.map((i) => i.title).join(', ') });
  if (tasks.length) text = t('calendar.day.withTasks', { day: text, titles: tasks.map((e) => e.task.title).join(', ') });
  if (dishes.length) text = t('calendar.day.withDishes', { day: text, titles: dishes.map((d) => d.title).join(', ') });
  if (money.length) text = t('calendar.day.withMoney', { day: text, titles: money.map(moneyName).join(', ') });
  return text;
}

export const WeekdayRow = () => (
  <div aria-hidden className="grid grid-cols-7 text-center text-xs font-medium text-muted-foreground">
    {WEEKDAYS.map((d) => (
      <span key={d} className="py-1">
        {t(`weekday.short.${d}`)}
      </span>
    ))}
  </div>
);

const MAX_DOTS = 3;

/** Bis zu drei Punkte: Termine in ihrer Farbe, Aufgaben hohl, Gerichte in der Farbe der Rezepte, Abbuchungen eckig, Fristen als Raute */
export const DayDots = ({ items, tasks, money, dishes }: { items: readonly Occurrence[]; tasks: readonly TaskEntry[]; money: readonly MoneyLine[]; dishes: readonly DishLine[] }) => (
  <span aria-hidden className="flex h-1.5 shrink-0 gap-0.5">
    {items.slice(0, MAX_DOTS).map((item) => (
      <span key={item.key} className={cn('size-1.5 rounded-full', colorClasses(item.color).swatch)} />
    ))}
    {tasks.slice(0, Math.max(0, MAX_DOTS - items.length)).map((entry) => (
      <span key={entry.key} className="size-1.5 rounded-full border border-mod-tasks" />
    ))}
    {dishes.slice(0, Math.max(0, MAX_DOTS - items.length - tasks.length)).map((line) => (
      <span key={line.key} className="size-1.5 rounded-full bg-mod-recipes" />
    ))}
    {money.slice(0, Math.max(0, MAX_DOTS - items.length - tasks.length - dishes.length)).map((line) => (
      <span key={line.key} className={cn('size-1.5 rounded-[1px]', line.entry?.type === 'cancel' ? 'rotate-45 bg-prio-orange' : 'bg-mod-finance')} />
    ))}
  </span>
);

export function DayNumber({ day, today, muted, holiday }: { day: string; today: string; muted: boolean; holiday: boolean }) {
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

/** Zwölf kleine Monate, ein Tipp irgendwo darauf öffnet ihn. Tage mit Terminen sind getönt und fett, Feiertage rot (Aufgaben nicht, sonst wäre fast alles markiert). */
export function YearView({
  rows,
  day,
  today,
  onOpenMonth,
  extras,
}: Pick<ViewProps, 'rows' | 'day' | 'today' | 'extras'> & { onOpenMonth: (first: string, from: HTMLElement) => void }) {
  const year = day.slice(0, 4);
  const months = useMemo(() => yearMonths(`${year}-01-01`), [year]);
  const byDay = useDays(rows, `${year}-01-01`, `${year}-12-31`);
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:gap-4 xl:grid-cols-4">
      {months.map((first) => {
        const name = monthName.format(toDate(first));
        return (
          <button
            key={first}
            type="button"
            data-month={first}
            onClick={(event) => onOpenMonth(first, event.currentTarget)}
            aria-label={t('calendar.month.open', { month: `${name} ${year}` })}
            aria-current={first.slice(0, 7) === today.slice(0, 7) ? 'date' : undefined}
            className="flex min-w-0 flex-col gap-1 rounded-xl p-1.5 text-left transition-colors hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
          >
            <span className={cn('px-1 font-semibold', first.slice(0, 7) === today.slice(0, 7) && 'text-mod-calendar')}>{name}</span>
            <span aria-hidden className="grid w-full grid-cols-7">
              {monthGrid(first).map((d) => {
                if (d.slice(0, 7) !== first.slice(0, 7)) return <span key={d} />;
                const busy = byDay.has(d);
                const holiday = extras.holiday(d);
                return (
                  <span key={d} className="flex h-7 min-w-0 items-center justify-center md:h-8">
                    <span
                      className={cn(
                        'flex size-[22px] items-center justify-center rounded-full text-xs tabular-nums md:size-7',
                        busy ? 'bg-mod-calendar/25 font-bold' : !holiday && 'text-muted-foreground',
                        holiday && cn('font-bold', holidayText),
                        d === today && 'ring-2 ring-mod-calendar',
                      )}
                    >
                      {Number(d.slice(8))}
                    </span>
                  </span>
                );
              })}
            </span>
          </button>
        );
      })}
    </div>
  );
}
