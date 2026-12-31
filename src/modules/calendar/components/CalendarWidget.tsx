import { useMemo } from 'react';
import { format } from 'date-fns';
import { LOCALE, t } from '@/shared/i18n';
import { addDays, toDate } from '@/shared/lib/days';
import { holidayOn } from '@/shared/lib/holidays';
import { useToday } from '@/shared/lib/useToday';
import type { WidgetProps } from '@/shared/modules/types';
import { useData } from '@/shared/sync/DataProvider';
import { WidgetList, WidgetSections } from '@/shared/ui/home-widget';
import { useCalendar } from '../data/hooks';
import { nextEvents, overAt, todaysEvents, type CalendarRows, type Occurrence } from '../data/occurrences';
import { monthGrid } from '../data/periods';
import { NO_DISHES, NO_MONEY, NO_TASKS } from './DayExtras';
import { shortWhen, when } from './describe';
import { DayDots, DayNumber, useDays, WeekdayRow } from './PeriodViews';

/** Außer heute zeigt das Widget so viele Tage */
const DAYS = 3;
const weekday = new Intl.DateTimeFormat(LOCALE, { weekday: 'short' });
const monthTitle = new Intl.DateTimeFormat(LOCALE, { month: 'long' });

type Shown = { rows: CalendarRows; today: string; /** heute, ohne schon Beendetes */ left: Occurrence[] };

/** Widget „Kalender“. Mittel: der nächste Termin heute und wie viel an den drei Tagen danach ist. Breit: heute und diese Tage. Groß: der Monat, darunter heute */
export default function CalendarWidget({ size }: WidgetProps) {
  const data = useCalendar();
  const today = useToday();
  // Die Startseite zeichnet jede Minute neu
  const time = format(new Date(), 'HH:mm');
  const rows = data?.rows;
  const left = useMemo(() => (rows ? todaysEvents(rows, today).filter((item) => (overAt(item, today) ?? '99') > time) : []), [rows, today, time]);
  if (!rows) return null;
  const shown = { rows, today, left };
  return size === 'widget' ? <Glance {...shown} /> : size === 'wide' ? <NextDays {...shown} /> : <Month {...shown} />;
}

const itemOf = (item: Occurrence, sub: string) => ({ key: item.key, text: item.title, sub, private: item.event.visibility === 'private' && t('calendar.private') });

function Glance({ rows, today, left }: Shown) {
  const days = Array.from({ length: DAYS }, (_, i) => addDays(today, i + 1));
  const byDay = useDays(rows, days[0]!, days[DAYS - 1]!);
  const [next] = left;
  const items = useMemo(() => (next ? [itemOf(next, shortWhen(next, today, today))] : []), [next, today]);
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <div className="flex min-h-0 flex-1 flex-col">
        <WidgetList items={items} empty={t('calendar.widget.today')} />
      </div>
      <ul className="shrink-0 border-t border-border pt-1.5 text-sm leading-5 text-muted-foreground">
        {days.map((day) => {
          const count = byDay.get(day)?.length ?? 0;
          return (
            <li key={day} className="flex justify-between gap-2">
              <span>{weekday.format(toDate(day))}</span>
              <span className={count ? 'text-foreground' : undefined}>{count === 1 ? t('calendar.widget.one') : count ? t('calendar.widget.count', { count }) : t('calendar.widget.free')}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function NextDays({ rows, today, left }: Shown) {
  const sections = useMemo(() => {
    // Was heute schon läuft, steht links
    const later = nextEvents(rows, today, addDays(today, DAYS), '00:00').filter(({ day }) => day > today);
    return [
      { key: 'today', title: t('today.title'), items: left.map((item) => itemOf(item, shortWhen(item, today, today))), empty: t('calendar.widget.today') },
      { key: 'next', title: t('calendar.widget.next'), items: later.map(({ day, item }) => itemOf(item, when(day, item, today))), empty: t('calendar.widget.none') },
    ];
  }, [rows, today, left]);
  return <WidgetSections size="wide" sections={sections} />;
}

function Month({ rows, today, left }: Shown) {
  const { households, householdId } = useData();
  const region = households.find((h) => h.id === householdId)?.region ?? null;
  const cells = monthGrid(today);
  const byDay = useDays(rows, cells[0]!, cells[cells.length - 1]!);
  const items = useMemo(() => left.map((item) => itemOf(item, shortWhen(item, today, today))), [left, today]);
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      {/* Vorgelesen wird nur, was heute ist; die Tage stehen im Kalender selbst */}
      <div aria-hidden className="flex min-h-0 flex-3 flex-col border-b border-border pb-1">
        <p className="shrink-0 text-sm font-semibold text-muted-foreground">{monthTitle.format(toDate(today))}</p>
        <WeekdayRow />
        <div className="grid min-h-0 flex-1 auto-rows-fr grid-cols-7">
          {cells.map((day) => (
            <span key={day} className="flex min-h-0 flex-col items-center justify-center">
              <DayNumber day={day} today={today} muted={day.slice(0, 7) !== today.slice(0, 7)} holiday={Boolean(holidayOn(region, day))} />
              <DayDots items={byDay.get(day) ?? []} tasks={NO_TASKS} money={NO_MONEY} dishes={NO_DISHES} />
            </span>
          ))}
        </div>
      </div>
      <div className="flex min-h-0 flex-1 flex-col">
        <WidgetList items={items} empty={t('calendar.widget.today')} />
      </div>
    </div>
  );
}
