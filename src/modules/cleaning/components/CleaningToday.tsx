import { useEffect, useMemo } from 'react';
import { cleaningWeek, dutyText, useTasks } from '@/modules/tasks/api';
import { t } from '@/shared/i18n';
import { useToday } from '@/shared/lib/useToday';
import type { TodayPoint, TodaySourceProps } from '@/shared/modules/types';

/** Karte „Heute“: eine Zeile für den Putzplan dieser Woche */
export default function CleaningToday({ onPoints }: TodaySourceProps) {
  const data = useTasks();
  const today = useToday();
  const points = useMemo<TodayPoint[] | null>(() => {
    if (!data) return null;
    const count = cleaningWeek(data.open, today).mine.length;
    if (!count) return [];
    return [{ key: 'cleaning', to: '/putzplan', lead: `${t('module.cleaning')}:`, text: dutyText(data.onDuty, count), overAt: null, keep: true, private: false }];
  }, [data, today]);
  useEffect(() => onPoints(points), [onPoints, points]);
  return null;
}
