import { useMemo } from 'react';
import { t } from '@/shared/i18n';
import { addDays, dayLabel, MAX_DAY, MIN_DAY } from '@/shared/lib/days';
import { Button } from '@/shared/ui/button';
import { agenda, earlierStart, laterEnd, STEP_DAYS } from '../data/occurrences';
import { HolidayName, NO_TASKS, type DayExtras } from './DayExtras';
import { DayList, type ViewProps } from './PeriodViews';

const earliest = (a: string | null, b: string | null) => (a && b ? (a < b ? a : b) : (a ?? b));
const latest = (a: string | null, b: string | null) => (a && b ? (a > b ? a : b) : (a ?? b));

/** Wie laterEnd, für die nächste Aufgabe nach `to` */
function endForTasks(tasksIn: DayExtras['tasksIn'], to: string): string | null {
  if (to >= MAX_DAY) return null;
  const next = [...tasksIn(addDays(to, 1), MAX_DAY).keys()].sort()[0];
  return next ? addDays(next, STEP_DAYS) : null;
}

/** Wie earlierStart, für die letzte Aufgabe vor `from`; vor heute stehen keine */
function startForTasks(tasksIn: DayExtras['tasksIn'], today: string, from: string): string | null {
  if (from <= today) return null;
  const last = [...tasksIn(today, addDays(from, -1)).keys()].sort().pop();
  return last ? addDays(last, -STEP_DAYS) : null;
}

/** Dasselbe für Abbuchungen, Fristen und Gerichte */
function endForDays(daysIn: DayExtras['moneyDays'], to: string): string | null {
  const next = to >= MAX_DAY ? undefined : daysIn(addDays(to, 1), MAX_DAY)[0];
  return next ? addDays(next, STEP_DAYS) : null;
}

function startForDays(daysIn: DayExtras['moneyDays'], from: string): string | null {
  const last = from <= MIN_DAY ? undefined : daysIn(MIN_DAY, addDays(from, -1)).at(-1);
  return last ? addDays(last, -STEP_DAYS) : null;
}

/** Termine der Reihe nach von `from` bis `to`. Den Zeitraum hält die Seite: Sie braucht ihn beim Speichern. */
export function AgendaView({
  rows,
  from,
  to,
  today,
  members,
  onOpen,
  onExtend,
  extras,
}: Pick<ViewProps, 'rows' | 'today' | 'members' | 'onOpen' | 'extras'> & {
  from: string;
  to: string;
  onExtend: (range: { from: string; to: string }) => void;
}) {
  const events = useMemo(() => new Map(agenda(rows, from, to).map((entry) => [entry.day, entry.items])), [rows, from, to]);
  const tasks = extras.tasksIn(from, to);
  // Tage mit Terminen, Aufgaben, Gerichten, Abbuchungen oder Feiertag; Feiertage nicht über jahrelange Lücken hinweg
  const days = useMemo(() => {
    const found = new Set([...events.keys(), ...tasks.keys(), ...extras.moneyDays(from, to), ...extras.dishDays(from, to)]);
    const holidays = new Set<string>();
    for (const near of [from, ...found]) {
      for (let i = -STEP_DAYS; i <= STEP_DAYS; i++) {
        const day = addDays(near, i);
        if (day >= from && day <= to && extras.holiday(day)) holidays.add(day);
      }
    }
    return [...new Set([...found, ...holidays])].sort();
  }, [events, tasks, extras, from, to]);
  const nextEnd = useMemo(
    () => [endForTasks(extras.tasksIn, to), endForDays(extras.moneyDays, to), endForDays(extras.dishDays, to)].reduce(earliest, laterEnd(rows, to)),
    [rows, extras.tasksIn, extras.moneyDays, extras.dishDays, to],
  );
  const nextStart = useMemo(
    () => [startForTasks(extras.tasksIn, today, from), startForDays(extras.moneyDays, from), startForDays(extras.dishDays, from)].reduce(latest, earlierStart(rows, from)),
    [rows, extras.tasksIn, extras.moneyDays, extras.dishDays, today, from],
  );
  return (
    <div className="flex pc:max-w-3xl flex-col gap-4">
      {nextStart ? (
        <Button variant="ghost" className="self-start text-muted-foreground" onClick={() => onExtend({ from: nextStart, to })}>
          {t('calendar.earlier')}
        </Button>
      ) : null}
      {days.map((day) => {
        const holiday = extras.holiday(day);
        return (
          <section key={day} aria-label={dayLabel(day, today)} className="flex flex-col gap-2">
            <div className="flex flex-wrap gap-x-3 px-1">
              <h2 className="text-sm font-semibold text-muted-foreground">{dayLabel(day, today)}</h2>
              {holiday ? <HolidayName holiday={holiday} /> : null}
            </div>
            <DayList items={events.get(day) ?? []} tasks={tasks.get(day) ?? NO_TASKS} day={day} today={today} members={members} onOpen={onOpen} extras={extras} />
          </section>
        );
      })}
      {days.length ? null : <p className="rounded-xl bg-muted px-4 py-3 text-muted-foreground">{t('calendar.empty')}</p>}
      {nextEnd ? (
        <Button variant="outline" className="self-start" onClick={() => onExtend({ from, to: nextEnd })}>
          {t('calendar.later')}
        </Button>
      ) : null}
    </div>
  );
}
