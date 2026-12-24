import { Plus } from 'lucide-react';
import { t } from '@/shared/i18n';
import { dayLabel, toDay } from '@/shared/lib/days';
import { Button } from '@/shared/ui/button';
import type { CategoryRow, CompletionRow } from '../data/tables';
import type { CleaningArea, TaskView } from '../data/views';
import { CategoryBadge } from './categoryStyle';
import { TaskItem } from './TaskItem';

/** Putzplan (`?ansicht=putzplan`): je Bereich, was ansteht, wer dran ist und wann zuletzt geputzt wurde */
export function CleaningPlan({
  areas,
  today,
  names,
  myMembershipId,
  showAssignee,
  readOnly,
  onComplete,
  onEdit,
  onNew,
}: {
  areas: readonly CleaningArea[];
  today: string;
  names: ReadonlyMap<string, string>;
  myMembershipId: string | null;
  showAssignee: boolean;
  readOnly: boolean;
  onComplete: (task: TaskView) => void;
  onEdit: (task: TaskView) => void;
  onNew: (area: CategoryRow) => void;
}) {
  const lastLine = (last: CompletionRow | null) => {
    if (!last) return t('tasks.plan.never');
    const day = dayLabel(toDay(new Date(last.completed_at)), today);
    if (!showAssignee) return t('tasks.plan.last', { day });
    const name = last.completed_by === myMembershipId ? t('tasks.by.me') : (names.get(last.completed_by) ?? t('members.former'));
    return t('tasks.plan.lastBy', { day, name });
  };

  return (
    <ul className="flex flex-col gap-3">
      {areas.map(({ area, tasks, last: lastInArea }) => (
        <li key={area.id} data-motion-card className="rounded-2xl border border-border bg-card">
          <div className="flex min-h-14 items-center gap-3 py-1 pr-1 pl-4">
            <CategoryBadge category={area} />
            <div className="min-w-0 flex-1">
              <h2 className="font-semibold [overflow-wrap:anywhere]">{area.name}</h2>
              {tasks.length ? null : (
                <p className="text-sm text-muted-foreground">{lastInArea ? lastLine(lastInArea) : t('tasks.plan.empty')}</p>
              )}
            </div>
            {readOnly ? null : (
              <Button variant="ghost" size="icon" aria-label={t('tasks.plan.add', { area: area.name })} onClick={() => onNew(area)}>
                <Plus />
              </Button>
            )}
          </div>
          {tasks.length ? (
            <ul className="divide-y divide-border border-t border-border">
              {tasks.map(({ task, last }) => (
                <TaskItem
                  key={task.id}
                  task={task}
                  today={today}
                  hideCategory
                  showAssignee={showAssignee}
                  footer={lastLine(last)}
                  readOnly={readOnly}
                  onComplete={onComplete}
                  onEdit={onEdit}
                />
              ))}
            </ul>
          ) : null}
        </li>
      ))}
    </ul>
  );
}
