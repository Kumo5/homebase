import { cleaningWeek, useTasks } from '@/modules/tasks/api';
import { t } from '@/shared/i18n';
import { useToday } from '@/shared/lib/useToday';
import type { HomeMarkProps } from '@/shared/modules/types';
import { HomeMark } from '@/shared/ui/home-mark';

/** Zahl am Symbol „Putzplan“: was bis Sonntag offen ist, meins und was niemandem zugeteilt ist */
export default function CleaningMark({ show }: HomeMarkProps) {
  const data = useTasks();
  const today = useToday();
  if (!show || !data) return null;
  const count = cleaningWeek(data.open, today).mine.length;
  return <HomeMark accent="cleaning" count={count} label={count ? t(count === 1 ? 'cleaning.mark.one' : 'cleaning.mark', { count }) : null} />;
}
