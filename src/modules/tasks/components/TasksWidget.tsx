import { useMemo } from 'react';
import { t } from '@/shared/i18n';
import { useToday } from '@/shared/lib/useToday';
import { WidgetList } from '@/shared/ui/home-widget';
import { useTasks } from '../data/hooks';
import { isCleaning, tileTasks } from '../data/views';

/** Widget „Aufgaben“: was heute fällig ist, für mich oder niemanden eingeteilt (wie die Kachel); abgehakt wird im Bereich */
export default function TasksWidget() {
  const data = useTasks();
  const today = useToday();
  const rows = useMemo(
    () =>
      data &&
      tileTasks(data.open, today).map((task) => ({
        key: task.id,
        text: task.title,
        sub: isCleaning(task) ? task.category!.name : null,
        private: task.visibility === 'private' && t('tasks.private'),
        urgent: task.due_on! < today && t('tasks.overdueHint'),
      })),
    [data, today],
  );
  return rows ? <WidgetList items={rows} empty={t('tasks.tile.none')} /> : null;
}
