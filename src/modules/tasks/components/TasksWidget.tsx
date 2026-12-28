import { useMemo } from 'react';
import { t } from '@/shared/i18n';
import { useToday } from '@/shared/lib/useToday';
import { dayLabel } from '@/shared/lib/days';
import type { WidgetProps } from '@/shared/modules/types';
import { WidgetList, WidgetSections } from '@/shared/ui/home-widget';
import { useTasks } from '../data/hooks';
import { isCleaning, tileAhead, tileTasks, type TaskView } from '../data/views';

/** Widget „Aufgaben“: was heute fällig ist, für mich oder niemanden eingeteilt (wie die Kachel); abgehakt wird im Bereich. Breit und Groß wie die Kacheln am PC */
export default function TasksWidget({ size }: WidgetProps) {
  const data = useTasks();
  const today = useToday();
  const sections = useMemo(() => {
    if (!data) return null;
    const area = (task: TaskView) => (isCleaning(task) ? task.category!.name : null);
    const day = (task: TaskView) => [task.due_on && dayLabel(task.due_on, today), area(task)].filter(Boolean).join(', ') || null;
    const section = (title: string, tasks: TaskView[], empty: string, sub: (task: TaskView) => string | null) => ({
      key: title,
      title,
      empty,
      items: tasks.map((task) => ({
        key: task.id,
        text: task.title,
        sub: sub(task),
        private: task.visibility === 'private' && t('tasks.private'),
        urgent: Boolean(task.due_on && task.due_on < today) && t('tasks.overdueHint'),
      })),
    });
    const { week, plan, undated } = tileAhead(data.open, today, size === 'large');
    return [
      section(t('tasks.tile.today'), tileTasks(data.open, today), t('tasks.tile.none'), area),
      section(t('tasks.tile.week'), week, t('tasks.tile.noneWeek'), day),
      section(t('tasks.tile.plan'), plan, t('tasks.tile.nonePlan'), day),
      section(t('tasks.tile.undated'), undated, t('tasks.tile.noneUndated'), () => null),
    ];
  }, [data, today, size]);
  if (!sections) return null;
  return size === 'widget' ? <WidgetList items={sections[0]!.items} empty={t('tasks.tile.none')} /> : <WidgetSections size={size} sections={sections} />;
}
