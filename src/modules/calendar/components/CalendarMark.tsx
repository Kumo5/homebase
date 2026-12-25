import { t } from '@/shared/i18n';
import { useToday } from '@/shared/lib/useToday';
import type { HomeMarkProps } from '@/shared/modules/types';
import { HomeMark } from '@/shared/ui/home-mark';
import { useCalendar } from '../data/hooks';
import { todaysEvents } from '../data/occurrences';

/** Zahl am Symbol „Kalender“: Termine heute */
export default function CalendarMark({ show }: HomeMarkProps) {
  const data = useCalendar();
  const today = useToday();
  if (!show || !data) return null;
  const count = todaysEvents(data.rows, today).length;
  return <HomeMark accent="calendar" count={count} label={count ? t(count === 1 ? 'calendar.mark.one' : 'calendar.mark', { count }) : null} />;
}
