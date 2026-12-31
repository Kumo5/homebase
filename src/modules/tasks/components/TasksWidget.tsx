import { useMemo } from 'react';
import { t } from '@/shared/i18n';
import { useToday } from '@/shared/lib/useToday';
import { dayLabel } from '@/shared/lib/days';
import type { WidgetProps } from '@/shared/modules/types';
import { WidgetList, WidgetSections } from '@/shared/ui/home-widget';
import { useTasks } from '../data/hooks';
import { inTab, othersTasks, tileAhead, tileTasks, type TaskView } from '../data/views';

/** Widget „Aufgaben“: was heute fällig ist, für mich oder niemanden eingeteilt (wie die Kachel); abgehakt wird im Bereich. Breit und Groß wie die Kacheln am PC, Groß dazu, was andere offen haben */
export default function TasksWidget({ size }: WidgetProps) {
  const data = useTasks();
  const today = useToday();
  const sections = useMemo(() => {
    if (!data) return null;
    const open = inTab(data.open, 'todos');
    const day = (task: TaskView) => task.due_on && dayLabel(task.due_on, today);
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
    const { week, undated } = tileAhead(open, today, size === 'large');
    return [
      section(t('tasks.tile.today'), tileTasks(open, today), t('tasks.tile.none'), () => null),
      section(t('tasks.tile.week'), week, t('tasks.tile.noneWeek'), day),
      section(t('tasks.tile.undated'), undated, t('tasks.tile.noneUndated'), () => null),
      // Allein gibt es keine anderen
      ...(data.members.length > 1
        ? [section(t('tasks.tile.others'), othersTasks(open), t('tasks.tile.noneOthers'), (task) => [task.assignee?.name ?? t('members.unnamed'), day(task)].filter(Boolean).join(', '))]
        : []),
    ];
  }, [data, today, size]);
  if (!sections) return null;
  return size === 'widget' ? <WidgetList items={sections[0]!.items} empty={t('tasks.tile.none')} /> : <WidgetSections size={size} sections={sections} />;
}
