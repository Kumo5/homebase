import { useMemo, type ReactNode } from 'react';
import { Plus } from 'lucide-react';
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
import { AgendaItem } from './AgendaItem';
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
};

function useDays(rows: CalendarRows, from: string, to: string) {
  return useMemo(() => eventsByDay(rows, from, to), [rows, from, to]);
}

export function EventList({ items, day, today, members, onOpen }: Pick<ViewProps, 'day' | 'today' | 'members' | 'onOpen'> & { items: readonly Occurrence[] }) {
  return (
    <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">
      {items.map((item) => (
        <AgendaItem key={item.key} item={item} day={day} today={today} members={members} onOpen={onOpen} />
      ))}
    </ul>
  );
}

export function DayView({ rows, day, today, members, onOpen, onCreate }: ViewProps) {
  const byDay = useDays(rows, day, day);
  const days = useMemo(() => [day], [day]);
  const { allDay } = useMemo(() => dayLayout(byDay.get(day) ?? [], day), [byDay, day]);
  return (
    <div className="flex flex-col gap-3">
      {allDay.length ? <EventList items={allDay} day={day} today={today} members={members} onOpen={onOpen} /> : null}
      <TimeGrid days={days} byDay={byDay} today={today} onOpen={onOpen} onCreate={onCreate} />
    </div>
  );
}

export function WeekView(props: ViewProps) {
  const { rows, day, today, members, onOpen, onOpenDay, onCreate } = props;
  const monday = periodOf('woche', day).from;
  const days = useMemo(() => weekDays(monday), [monday]);
  const byDay = useDays(rows, days[0]!, days[6]!);
  // Sieben Spalten wären auf dem Handy zu schmal
  if (!useIsPhone()) return <TimeGrid days={days} byDay={byDay} today={today} onOpen={onOpen} onOpenDay={onOpenDay} onCreate={onCreate} />;
  return (
    <div className="flex flex-col gap-3">
      {days.map((d) => (
        <DayBlock key={d} day={d} today={today} onOpenDay={onOpenDay} onCreate={onCreate}>
          {byDay.has(d) ? <EventList items={byDay.get(d)!} day={d} today={today} members={members} onOpen={onOpen} /> : null}
        </DayBlock>
      ))}
    </div>
  );
}

/** Ein Tag als Überschrift (öffnet ihn) mit seinen Terminen */
function DayBlock({ day, today, onOpenDay, onCreate, children }: Pick<ViewProps, 'day' | 'today' | 'onOpenDay' | 'onCreate'> & { children: ReactNode }) {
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
        {children ? null : <span className="flex-1 text-sm text-muted-foreground">{t('calendar.day.nothing')}</span>}
        {onCreate ? (
          <Button variant="ghost" size="icon" className="text-muted-foreground" onClick={() => onCreate(day)} aria-label={t('calendar.day.new', { day: fullDay(day) })}>
            <Plus />
          </Button>
        ) : null}
      </div>
      {children}
    </section>
  );
}

/** Für Bildschirmleser: „Donnerstag, 24. Dezember 2026, Termine: Chor, Urlaub“ */
const dayText = (day: string, items: readonly Occurrence[]) =>
  items.length ? t('calendar.day.with', { day: fullDay(day), titles: items.map((i) => i.title).join(', ') }) : fullDay(day);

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
  const { rows, day, today, members, onOpen, onOpenDay, onCreate } = props;
  const phone = useIsPhone();
  const month = day.slice(0, 7);
  const cells = useMemo(() => monthGrid(`${month}-01`), [month]);
  const byDay = useDays(rows, cells[0]!, cells[cells.length - 1]!);
  return (
    <div className="flex flex-col gap-4">
      <div>
        <WeekdayRow />
        <div className="grid grid-cols-7 gap-px overflow-hidden rounded-2xl border border-border bg-border">
          {cells.map((d) => {
            const items = byDay.get(d) ?? [];
            const selected = phone && d === day;
            const extra = items.length > MONTH_TITLES ? items.length - MONTH_TITLES + 1 : 0;
            return (
              <button
                key={d}
                type="button"
                data-day={d}
                aria-label={dayText(d, items)}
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
                <DayNumber day={d} today={today} muted={d.slice(0, 7) !== month} />
                {phone ? (
                  <span aria-hidden className="flex h-1.5 gap-0.5">
                    {items.slice(0, MONTH_DOTS).map((item) => (
                      <span key={item.key} className={cn('size-1.5 rounded-full', colorClasses(item.color).swatch)} />
                    ))}
                  </span>
                ) : (
                  <span aria-hidden className="flex min-w-0 flex-col gap-0.5 text-left text-xs">
                    {items.slice(0, extra ? MONTH_TITLES - 1 : MONTH_TITLES).map((item) => (
                      <span key={item.key} className={cn('truncate rounded-sm border-l-3 px-1 py-0.5', colorClasses(item.color).soft, colorClasses(item.color).border)}>
                        <PrivateMark item={item} />
                        {item.starts_on === d && item.start_time ? <span className="text-muted-foreground tabular-nums">{item.start_time} </span> : null}
                        {item.title}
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
        <DayBlock day={day} today={today} onOpenDay={onOpenDay} onCreate={onCreate}>
          {byDay.has(day) ? <EventList items={byDay.get(day)!} day={day} today={today} members={members} onOpen={onOpen} /> : null}
        </DayBlock>
      ) : null}
    </div>
  );
}

function DayNumber({ day, today, muted }: { day: string; today: string; muted: boolean }) {
  return (
    <span
      className={cn(
        'flex size-6 shrink-0 items-center justify-center rounded-full text-sm tabular-nums',
        day === today ? 'bg-mod-calendar font-semibold text-on-accent' : muted && 'text-muted-foreground',
      )}
    >
      {Number(day.slice(8))}
    </span>
  );
}

const monthName = new Intl.DateTimeFormat(LOCALE, { month: 'long' });

/** Zwölf kleine Monate. Tage mit Terminen sind getönt und fett; Tipp öffnet den Tag, Tipp auf den Namen den Monat. */
export function YearView({ rows, day, today, onOpenDay, onOpenMonth }: Pick<ViewProps, 'rows' | 'day' | 'today' | 'onOpenDay'> & { onOpenMonth: (day: string) => void }) {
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
                return (
                  <button
                    key={d}
                    type="button"
                    data-day={d}
                    // Mit der Tastatur nur über Tage mit Terminen, sonst wären es 365 Schritte
                    tabIndex={items.length || d === today ? 0 : -1}
                    aria-label={dayText(d, items)}
                    aria-current={d === today ? 'date' : undefined}
                    onClick={() => onOpenDay(d)}
                    className="flex h-8 min-w-0 items-center justify-center focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
                  >
                    <span
                      className={cn(
                        'flex size-[22px] items-center justify-center rounded-full text-xs tabular-nums md:size-7',
                        items.length ? 'bg-mod-calendar/25 font-bold' : 'text-muted-foreground',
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
