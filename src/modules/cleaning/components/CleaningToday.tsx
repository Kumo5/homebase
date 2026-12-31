import { useEffect, useMemo } from 'react';
import { cleaningWeek, dutyText, inTab, useTasks } from '@/modules/tasks/api';
import { t } from '@/shared/i18n';
import { addDays } from '@/shared/lib/days';
import { useToday } from '@/shared/lib/useToday';
import type { TodayPoint, TodaySourceProps } from '@/shared/modules/types';

/** Karte „Heute“: eine Zeile für den Putzplan dieser Woche; morgen, was genau dann fällig wird */
export default function CleaningToday({ onPoints, tomorrow }: TodaySourceProps) {
  const data = useTasks();
  const today = useToday();
  const points = useMemo<TodayPoint[] | null>(() => {
    if (!data) return null;
    const day = addDays(today, 1);
    const due = tomorrow ? inTab(data.open, 'putzplan').filter((task) => task.due_on === day && (task.mine || !task.assignee)) : cleaningWeek(data.open, today).mine;
    if (!due.length) return [];
    const text = tomorrow ? due.map((task) => task.title).join(', ') : dutyText(data.onDuty, due.length);
    return [{ key: 'cleaning', to: '/putzplan', lead: `${t('module.cleaning')}:`, text, overAt: null, keep: true, private: Boolean(tomorrow) && due.some((task) => task.visibility === 'private') }];
  }, [data, today, tomorrow]);
  useEffect(() => onPoints(points), [onPoints, points]);
  return null;
}
