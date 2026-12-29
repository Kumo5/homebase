import { t } from '@/shared/i18n';
import { useToday } from '@/shared/lib/useToday';
import type { HomeMarkProps } from '@/shared/modules/types';
import { HomeMark } from '@/shared/ui/home-mark';
import { useTasks } from '../data/hooks';
import { inTab, tileTasks } from '../data/views';

/** Zahl am Symbol „Aufgaben“: heute fällig oder überfällig, meine und nicht zugeteilte (wie die Kachel) */
export default function TasksMark({ show }: HomeMarkProps) {
  const data = useTasks();
  const today = useToday();
  if (!show || !data) return null;
  const count = tileTasks(inTab(data.open, 'todos'), today).length;
  return <HomeMark accent="tasks" count={count} label={count ? t(count === 1 ? 'tasks.mark.one' : 'tasks.mark', { count }) : null} />;
}
