import { useEffect, useMemo } from 'react';
import { t } from '@/shared/i18n';
import { addDays } from '@/shared/lib/days';
import { useToday } from '@/shared/lib/useToday';
import type { TodayPoint, TodaySourceProps } from '@/shared/modules/types';
import { useCalendar } from '../data/hooks';
import { overAt, todaysEvents, type Occurrence } from '../data/occurrences';

function leadOf(item: Occurrence, today: string): string {
  if (item.starts_on === today && item.start_time) return item.start_time;
  const end = overAt(item, today);
  return end ? t('calendar.until', { day: end }) : t('calendar.allDay');
}

/** Karte „Heute“: je Termin eine Zeile, Ganztägiges zuerst, dann nach Uhrzeit */
export default function CalendarToday({ onPoints, tomorrow }: TodaySourceProps) {
  const data = useCalendar();
  const now = useToday();
  const today = tomorrow ? addDays(now, 1) : now;
  const over = (item: Occurrence) => {
    const time = overAt(item, today);
    return time && `${today}T${time}`;
  };
  const points = useMemo<TodayPoint[] | null>(
    () =>
      data
        ? todaysEvents(data.rows, today).map((item) => ({
            key: item.key,
            to: `/kalender?termin=${item.event.id}&tag=${item.originalOn}`,
            lead: leadOf(item, today),
            text: item.title,
            overAt: over(item),
            keep: false,
            private: item.event.visibility === 'private',
          }))
        : null,
    [data, today],
  );
  useEffect(() => onPoints(points), [onPoints, points]);
  return null;
}
