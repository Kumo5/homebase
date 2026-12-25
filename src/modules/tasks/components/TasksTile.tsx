import { ListTodo, Plus } from 'lucide-react';
import { reportError, toUserMessage } from '@/shared/errors/errors';
import { t } from '@/shared/i18n';
import { cn } from '@/shared/lib/utils';
import { useToday } from '@/shared/lib/useToday';
import { useData } from '@/shared/sync/DataProvider';
import { Checkbox } from '@/shared/ui/checkbox';
import { HomeTile, HomeTileSkeleton, TileAction, TileDot, TileLink, TileLock, TileText } from '@/shared/ui/home-tile';
import { notify } from '@/shared/ui/notify';
import { useTasks } from '../data/hooks';
import { completeTask } from '../data/repository';
import { isCleaning, tileTasks, type TaskView } from '../data/views';
import { tasksCheckbox } from './TaskItem';

/**
 * Kachel „Aufgaben“ (Regel in docs/DESIGN.md): fällige Aufgaben, die mir oder niemandem zugeteilt sind,
 * direkt abhakbar, Tipp öffnet sie. Roter Punkt = überfällig, keine Zahlen. Eigenes Privates trägt ein Schloss;
 * Privates der anderen kommt gar nicht erst auf dieses Gerät. Jede Zeile öffnet den Reiter, in dem die Aufgabe steht;
 * die Überschrift den zuletzt benutzten.
 */
export default function TasksTile() {
  const { db, userId, householdId, canWrite } = useData();
  const data = useTasks();
  const today = useToday();
  if (!data) return <HomeTileSkeleton />;

  const linkTo = (task: TaskView) =>
    `/aufgaben?ansicht=${isCleaning(task) ? 'putzplan' : 'heute'}${canWrite ? `&aufgabe=${task.id}` : ''}`;

  function complete(task: TaskView) {
    completeTask(db, { userId, householdId }, task.id, task.due_on).catch((error: unknown) => {
      reportError(error, 'Aufgabe abhaken');
      notify.error(toUserMessage(error));
    });
  }

  return (
    <HomeTile
      title={t('module.tasks')}
      icon={ListTodo}
      accent="tasks"
      to="/aufgaben"
      label={t('tasks.tile.due')}
      items={tileTasks(data.open, today)}
      itemKey={(task) => task.id}
      empty={t('tasks.tile.none')}
      more="/aufgaben"
      footer={
        <>
          <TileAction to="/aufgaben?ansicht=heute" className="text-muted-foreground">
            {t('tasks.tab.todos')}
          </TileAction>
          <TileAction to="/aufgaben?ansicht=putzplan" className="text-muted-foreground">
            {t('tasks.plan.title')}
          </TileAction>
          {canWrite ? (
            <TileAction to="/aufgaben?ansicht=heute&neu=aufgabe" aria-label={t('tasks.tile.new')} className="ml-auto">
              <Plus aria-hidden className="size-4 text-mod-tasks" />
              {t('tasks.tile.newShort')}
            </TileAction>
          ) : null}
        </>
      }
    >
      {(task) => (
        <div className="flex items-center gap-1">
          {canWrite ? (
            <Checkbox
              checked={false}
              onCheckedChange={() => complete(task)}
              aria-label={t('tasks.check', { title: task.title })}
              className={cn(tasksCheckbox, 'ml-3 shrink-0')}
            />
          ) : null}
          <TileLink to={linkTo(task)} className="flex-1">
            <TileText sub={isCleaning(task) ? task.category!.name : null}>{task.title}</TileText>
            {task.visibility === 'private' ? <TileLock label={t('tasks.private')} /> : null}
            {task.due_on! < today ? <TileDot color="red" label={t('tasks.overdueHint')} /> : null}
          </TileLink>
        </div>
      )}
    </HomeTile>
  );
}
