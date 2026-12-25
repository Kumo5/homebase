import { useEffect, useMemo } from 'react';
import { t } from '@/shared/i18n';
import { useToday } from '@/shared/lib/useToday';
import type { TodayPoint, TodaySourceProps } from '@/shared/modules/types';
import { useTasks } from '../data/hooks';
import { isCleaning, tileTasks } from '../data/views';

/** Karte „Heute“: alle fälligen Aufgaben zusammen in einer Zeile */
export default function TasksToday({ onPoints }: TodaySourceProps) {
  const data = useTasks();
  const today = useToday();
  const points = useMemo<TodayPoint[] | null>(() => {
    if (!data) return null;
    const due = tileTasks(data.open, today);
    if (!due.length) return [];
    const [lead = '', rest = ''] = t(due.length === 1 ? 'tasks.today.one' : 'tasks.today').split('|');
    return [
      {
        key: 'tasks',
        to: `/aufgaben?ansicht=${due.every(isCleaning) ? 'putzplan' : 'heute'}`,
        lead: lead.replace('{count}', String(due.length)),
        text: rest,
        overAt: null,
        keep: true,
        private: false,
      },
    ];
  }, [data, today]);
  useEffect(() => onPoints(points), [onPoints, points]);
  return null;
}
