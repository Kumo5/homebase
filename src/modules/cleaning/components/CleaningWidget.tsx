import { useMemo } from 'react';
import { cleaningWeek, inTab, useTasks, type TaskView } from '@/modules/tasks/api';
import { t } from '@/shared/i18n';
import { dayLabel } from '@/shared/lib/days';
import { useToday } from '@/shared/lib/useToday';
import type { WidgetProps } from '@/shared/modules/types';
import { WidgetList, WidgetSections } from '@/shared/ui/home-widget';
import { dutyLine, laterChores } from './describe';

/** Widget „Putzplan“: wer dran ist und was bis Sonntag für mich oder niemanden ansteht (wie die Kachel); Breit und Groß zeigen dazu, was danach kommt */
export default function CleaningWidget({ size }: WidgetProps) {
  const data = useTasks();
  const today = useToday();
  const shown = useMemo(() => {
    if (!data) return null;
    const items = (tasks: readonly TaskView[]) =>
      tasks.map((task) => ({
        key: task.id,
        text: task.title,
        sub: [task.category?.name, task.due_on && dayLabel(task.due_on, today)].filter(Boolean).join(', '),
        private: task.visibility === 'private' && t('tasks.private'),
        urgent: Boolean(task.due_on && task.due_on < today) && t('tasks.overdueHint'),
      }));
    return { week: items(cleaningWeek(data.open, today).mine), later: items(laterChores(inTab(data.open, 'putzplan'), today)), duty: dutyLine(data.onDuty) };
  }, [data, today]);
  if (!shown) return null;
  if (size === 'widget') return <WidgetList items={shown.week} note={shown.duty ?? undefined} empty={shown.duty ? `${shown.duty}. ${t('cleaning.week.none')}` : t('cleaning.week.none')} />;
  return (
    <WidgetSections
      size={size}
      sections={[
        { key: 'week', title: [t('cleaning.view.woche'), shown.duty].filter(Boolean).join(': '), items: shown.week, empty: t('cleaning.week.none') },
        { key: 'later', title: t('cleaning.later'), items: shown.later, empty: t('cleaning.later.none') },
      ]}
    />
  );
}
