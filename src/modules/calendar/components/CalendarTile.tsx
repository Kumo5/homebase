import { Calendar, Plus } from 'lucide-react';
import { Link } from 'react-router';
import { LOCALE, t } from '@/shared/i18n';
import { addDays, dayLabel, toDate } from '@/shared/lib/days';
import { holidayOn } from '@/shared/lib/holidays';
import { useToday } from '@/shared/lib/useToday';
import { cn } from '@/shared/lib/utils';
import type { TileProps } from '@/shared/modules/types';
import { useData } from '@/shared/sync/DataProvider';
import { colorClasses } from '@/shared/ui/colors';
import { HomeTile, HomeTileSkeleton, TileAction, TileFrame, TileLink, TileList, TileLock, TileText } from '@/shared/ui/home-tile';
import { useCalendar } from '../data/hooks';
import { lastShownDay, tileDays, type CalendarRows, type Occurrence } from '../data/occurrences';
import { monthGrid } from '../data/periods';
import { NO_MONEY, NO_TASKS } from './DayExtras';
import { fullDay, shortWhen } from './describe';
import { DayDots, DayNumber, dayText, useDays, WeekdayRow } from './PeriodViews';

/** „Heute, 18:00 Uhr“, „Morgen, ganztägig“ */
function when(day: string, item: Parameters<typeof shortWhen>[0], today: string): string {
  const text = shortWhen(item, day, today);
  return `${dayLabel(day, today)}, ${text.charAt(0).toLowerCase()}${text.slice(1)}`;
}

/**
 * Kachel „Kalender“ (Regel in docs/DESIGN.md). Klein: Termine von heute und morgen. Breit: die nächsten vier Tage nebeneinander.
 * Groß: darüber noch der Monat. Ein Tipp öffnet den Termin oder den Tag.
 */
export default function CalendarTile({ size }: TileProps) {
  const { canWrite } = useData();
  const data = useCalendar();
  const today = useToday();
  if (!data) return <HomeTileSkeleton size={size} />;

  const head = {
    title: t('module.calendar'),
    icon: Calendar,
    accent: 'calendar',
    to: '/kalender',
    footer: canWrite ? (
      <TileAction to="/kalender?neu=termin">
        <Plus aria-hidden className="size-4 text-mod-calendar" />
        {t('calendar.new')}
      </TileAction>
    ) : null,
  } as const;

  if (size !== 'small') {
    return (
      <TileFrame {...head} size={size}>
        {size === 'large' ? <TileMonth rows={data.rows} today={today} /> : null}
        <NextDays rows={data.rows} today={today} />
      </TileFrame>
    );
  }
  return (
    <HomeTile {...head} label={t('calendar.tile.events')} items={tileDays(data.rows, today)} itemKey={({ item }) => item.key} empty={t('calendar.tile.none')} more="/kalender">
      {({ day, item }) => <EventLink item={item} sub={when(day, item, today)} />}
    </HomeTile>
  );
}

function EventLink({ item, sub, className }: { item: Occurrence; sub: string; className?: string }) {
  return (
    <TileLink to={`/kalender?termin=${item.event.id}&tag=${item.originalOn}`} className={className}>
      <span aria-hidden className={cn('h-8 w-1 shrink-0 rounded-full', colorClasses(item.color).swatch)} />
      <TileText sub={sub}>{item.title}</TileText>
      {item.event.visibility === 'private' ? <TileLock label={t('calendar.private')} /> : null}
    </TileLink>
  );
}

const dayAddress = (day: string) => `/kalender?ansicht=tag&datum=${day}`;
const DAYS = 4;

/** In den schmalen Spalten ohne „Uhr“: „09:00 bis 10:00“ */
function tightWhen(item: Occurrence, day: string, today: string): string {
  const { start_time: from, end_time: to } = item;
  return from && to && from !== to && item.starts_on === day && lastShownDay(item) === day ? t('calendar.tile.range', { from, to }) : shortWhen(item, day, today);
}

/** Heute und die drei Tage danach nebeneinander; Mehrtägiges steht an jedem seiner Tage */
function NextDays({ rows, today }: { rows: CalendarRows; today: string }) {
  const days = Array.from({ length: DAYS }, (_, i) => addDays(today, i));
  const byDay = useDays(rows, today, days[DAYS - 1]!);
  return (
    <div className="grid h-55 grid-cols-4 divide-x divide-border">
      {days.map((day) => {
        const items = byDay.get(day) ?? [];
        return (
          <section key={day} aria-label={fullDay(day)} className="min-w-0 px-1">
            <TileLink to={dayAddress(day)} aria-label={t('calendar.day.open', { day: fullDay(day) })} className={cn('px-2 text-sm font-semibold', day === today ? 'text-mod-calendar' : 'text-muted-foreground')}>
              <span className="truncate">{dayLabel(day, today)}</span>
            </TileLink>
            {items.length ? (
              <TileList label={t('calendar.tile.events')} items={items} max={DAYS} itemKey={(item) => item.key} more={dayAddress(day)} compact>
                {(item) => <EventLink item={item} sub={tightWhen(item, day, today)} className="gap-2 px-2" />}
              </TileList>
            ) : (
              <p className="px-2 pt-2.5 text-sm text-muted-foreground">{t('calendar.tile.free')}</p>
            )}
          </section>
        );
      })}
    </div>
  );
}

const monthTitle = new Intl.DateTimeFormat(LOCALE, { month: 'long', year: 'numeric' });

/** Der laufende Monat mit Punkten an Tagen mit Terminen */
function TileMonth({ rows, today }: { rows: CalendarRows; today: string }) {
  const { households, householdId } = useData();
  const region = households.find((h) => h.id === householdId)?.region ?? null;
  const cells = monthGrid(today);
  const byDay = useDays(rows, cells[0]!, cells[cells.length - 1]!);
  return (
    <div className="mb-1 flex h-[calc(100%-13.75rem-4px)] flex-col border-b border-border pb-1">
      <p className="flex h-9 shrink-0 items-center px-3 font-semibold">{monthTitle.format(toDate(today))}</p>
      <WeekdayRow />
      <ul className="grid min-h-0 flex-1 auto-rows-fr grid-cols-7">
        {cells.map((day) => {
          const items = byDay.get(day) ?? [];
          const holiday = holidayOn(region, day);
          return (
            <li key={day} className="min-w-0">
              <Link
                to={dayAddress(day)}
                aria-label={dayText(day, items, NO_TASKS, holiday, NO_MONEY)}
                aria-current={day === today ? 'date' : undefined}
                className="flex h-full flex-col items-center justify-center gap-1 rounded-lg transition-colors hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
              >
                <DayNumber day={day} today={today} muted={day.slice(0, 7) !== today.slice(0, 7)} holiday={Boolean(holiday)} />
                <DayDots items={items} tasks={NO_TASKS} money={NO_MONEY} />
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
