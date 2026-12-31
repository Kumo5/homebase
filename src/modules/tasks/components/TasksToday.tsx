import { useEffect, useMemo } from 'react';
import { t } from '@/shared/i18n';
import { addDays } from '@/shared/lib/days';
import { useToday } from '@/shared/lib/useToday';
import type { TodayPoint, TodaySourceProps } from '@/shared/modules/types';
import { useTasks } from '../data/hooks';
import { inTab, tileTasks } from '../data/views';

/** Karte „Heute“: alle fälligen Aufgaben zusammen in einer Zeile; morgen nur, was genau dann fällig wird */
export default function TasksToday({ onPoints, tomorrow }: TodaySourceProps) {
  const data = useTasks();
  const today = useToday();
  const points = useMemo<TodayPoint[] | null>(() => {
    if (!data) return null;
    const open = inTab(data.open, 'todos');
    const day = addDays(today, 1);
    const due = tomorrow ? tileTasks(open, day).filter((task) => task.due_on === day) : tileTasks(open, today);
    if (!due.length) return [];
    const [lead = '', rest = ''] = t(due.length === 1 ? 'tasks.today.one' : 'tasks.today').split('|');
    return [
      {
        key: 'tasks',
        to: `/aufgaben?ansicht=${tomorrow ? 'alle' : 'heute'}`,
        lead: lead.replace('{count}', String(due.length)),
        text: rest,
        overAt: null,
        keep: true,
        private: false,
      },
    ];
  }, [data, today, tomorrow]);
  useEffect(() => onPoints(points), [onPoints, points]);
  return null;
}
