import { useMemo } from 'react';
import { format } from 'date-fns';
import { t } from '@/shared/i18n';
import { addDays, dayLabel } from '@/shared/lib/days';
import { useToday } from '@/shared/lib/useToday';
import type { WidgetProps, WidgetSize } from '@/shared/modules/types';
import { WidgetList, WidgetSections } from '@/shared/ui/home-widget';
import { useCalendar } from '../data/hooks';
import { nextEvents, type CalendarRows } from '../data/occurrences';
import { shortWhen, when } from './describe';
import { useDays } from './PeriodViews';

/** So weit voraus schaut das Widget */
const WEEKS = 4;

/** Widget „Kalender“: die nächsten Termine, jeder nur einmal, auch wenn er mehrere Tage dauert. Breit und Groß zeigen heute und die nächsten Tage */
export default function CalendarWidget({ size }: WidgetProps) {
  const data = useCalendar();
  const today = useToday();
  if (!data) return null;
  return size === 'widget' ? <NextEvents rows={data.rows} today={today} /> : <NextDays rows={data.rows} today={today} size={size} />;
}

/** Heute und morgen, in Groß vier Tage; Mehrtägiges steht an jedem seiner Tage */
function NextDays({ rows, today, size }: { rows: CalendarRows; today: string; size: WidgetSize }) {
  const last = addDays(today, 3);
  const byDay = useDays(rows, today, last);
  const sections = useMemo(
    () =>
      [0, 1, 2, 3].map((i) => {
        const day = addDays(today, i);
        const items = (byDay.get(day) ?? []).map((item) => ({
          key: item.key,
          text: item.title,
          sub: shortWhen(item, day, today),
          private: item.event.visibility === 'private' && t('calendar.private'),
        }));
        return { key: day, title: dayLabel(day, today), items, empty: t('calendar.tile.free') };
      }),
    [byDay, today],
  );
  return <WidgetSections size={size} sections={sections} />;
}

function NextEvents({ rows: events, today }: { rows: CalendarRows; today: string }) {
  // Die Startseite zeichnet jede Minute neu
  const time = format(new Date(), 'HH:mm');
  const rows = useMemo(
    () =>
      nextEvents(events, today, addDays(today, WEEKS * 7), time).map(({ day, item }) => ({
        key: item.key,
        text: item.title,
        sub: when(day, item, today),
        private: item.event.visibility === 'private' && t('calendar.private'),
      })),
    [events, today, time],
  );
  return <WidgetList items={rows} empty={t('calendar.widget.none')} />;
}
