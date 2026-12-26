import { useMemo } from 'react';
import { format } from 'date-fns';
import { t } from '@/shared/i18n';
import { addDays } from '@/shared/lib/days';
import { useToday } from '@/shared/lib/useToday';
import { WidgetList } from '@/shared/ui/home-widget';
import { useCalendar } from '../data/hooks';
import { nextEvents } from '../data/occurrences';
import { when } from './describe';

/** So weit voraus schaut das Widget */
const WEEKS = 4;

/** Widget „Kalender“: die nächsten Termine, jeder nur einmal, auch wenn er mehrere Tage dauert */
export default function CalendarWidget() {
  const data = useCalendar();
  const today = useToday();
  // Die Startseite zeichnet jede Minute neu
  const time = format(new Date(), 'HH:mm');
  const rows = useMemo(
    () =>
      data &&
      nextEvents(data.rows, today, addDays(today, WEEKS * 7), time).map(({ day, item }) => ({
        key: item.key,
        text: item.title,
        sub: when(day, item, today),
        private: item.event.visibility === 'private' && t('calendar.private'),
      })),
    [data, today, time],
  );
  return rows ? <WidgetList items={rows} empty={t('calendar.widget.none')} /> : null;
}
