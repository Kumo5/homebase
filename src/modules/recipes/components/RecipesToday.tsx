import { useEffect, useMemo } from 'react';
import { LOCALE, t } from '@/shared/i18n';
import { addDays } from '@/shared/lib/days';
import { useToday } from '@/shared/lib/useToday';
import type { TodayPoint, TodaySourceProps } from '@/shared/modules/types';
import { dishAddress, useDishLines } from '../data/dishLines';

const list = new Intl.ListFormat(LOCALE, { type: 'conjunction' });

/** Karte „Heute“: „Heute gibt es …“ in einer Zeile, weg, sobald alles gekocht ist */
export default function RecipesToday({ onPoints, tomorrow }: TodaySourceProps) {
  const days = useDishLines();
  const now = useToday();
  const today = tomorrow ? addDays(now, 1) : now;
  const points = useMemo<TodayPoint[] | null>(() => {
    if (!days) return null;
    const open = (days.get(today) ?? []).filter((line) => !line.cooked);
    if (!open.length) return [];
    return [
      {
        key: 'dishes',
        to: dishAddress(open.length === 1 ? open[0]! : { recipeId: null, day: today }),
        lead: t(tomorrow ? 'recipes.tomorrow' : 'recipes.today'),
        text: list.format(open.map((line) => line.title)),
        overAt: null,
        keep: true,
        private: false,
      },
    ];
  }, [days, today, tomorrow]);
  useEffect(() => onPoints(points), [onPoints, points]);
  return null;
}
