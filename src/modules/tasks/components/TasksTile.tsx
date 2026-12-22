import { useId } from 'react';
import { Link } from 'react-router';
import { ChevronRight, ListTodo, Lock, Plus } from 'lucide-react';
import { reportError, toUserMessage } from '@/shared/errors/errors';
import { t } from '@/shared/i18n';
import { cn } from '@/shared/lib/utils';
import { useToday } from '@/shared/lib/useToday';
import { useData } from '@/shared/sync/DataProvider';
import { Checkbox } from '@/shared/ui/checkbox';
import { ModuleIcon } from '@/shared/ui/module-icon';
import { notify } from '@/shared/ui/notify';
import { useTasks } from '../data/hooks';
import { completeTask } from '../data/repository';
import { tileTasks, type TaskView } from '../data/views';
import { tasksCheckbox } from './TaskItem';

const rowLink =
  'flex min-h-11 items-center gap-3 rounded-lg px-3 transition-colors hover:bg-muted/60 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none';

/**
 * Kachel „Aufgaben“ (Regel in docs/DESIGN.md): bis zu 5 fällige Aufgaben, die mir oder niemandem zugeteilt sind,
 * direkt abhakbar, Tipp öffnet sie. Roter Punkt = überfällig, keine Zahlen. Eigenes Privates trägt ein Schloss;
 * Privates der anderen kommt gar nicht erst auf dieses Gerät.
 */
export default function TasksTile() {
  const { db, userId, householdId, canWrite } = useData();
  const data = useTasks();
  const today = useToday();
  const titleId = useId();
  if (!data) return <div className="h-32 rounded-2xl border border-border bg-card" aria-hidden />;
  const { tasks, more } = tileTasks(data.open, today);

  function complete(task: TaskView) {
    completeTask(db, { userId, householdId }, task.id, task.due_on).catch((error: unknown) => {
      reportError(error, 'Aufgabe abhaken');
      notify.error(toUserMessage(error));
    });
  }

  return (
    <section aria-labelledby={titleId} className="flex flex-col gap-1 rounded-2xl border border-border bg-card p-2">
      <Link to="/aufgaben" className={cn(rowLink, 'group min-h-12 py-1')}>
        <ModuleIcon icon={ListTodo} accent="tasks" size="sm" />
        <span id={titleId} className="flex-1 font-semibold">
          {t('module.tasks')}
        </span>
        <ChevronRight aria-hidden className="size-5 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
      </Link>

      {tasks.length ? (
        <ul aria-label={t('tasks.tile.due')} className="flex flex-col border-t border-border pt-1">
          {tasks.map((task) => (
            <li key={task.id} className="flex items-center gap-1">
              {canWrite ? (
                <Checkbox
                  checked={false}
                  onCheckedChange={() => complete(task)}
                  aria-label={t('tasks.check', { title: task.title })}
                  className={cn(tasksCheckbox, 'ml-3')}
                />
              ) : null}
              <Link to={canWrite ? `/aufgaben?aufgabe=${task.id}` : '/aufgaben'} className={cn(rowLink, 'min-w-0 flex-1')}>
                <span className="min-w-0 flex-1 py-2 [overflow-wrap:anywhere]">{task.title}</span>
                {task.visibility === 'private' ? (
                  <>
                    <Lock aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                    <span className="sr-only">, {t('tasks.private')}</span>
                  </>
                ) : null}
                {task.due_on! < today ? (
                  <>
                    <span aria-hidden className="size-2.5 shrink-0 rounded-full bg-prio-rot" />
                    <span className="sr-only">, {t('tasks.overdueHint')}</span>
                  </>
                ) : null}
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="border-t border-border px-3 pt-3 pb-2 text-sm text-muted-foreground">{t('tasks.tile.none')}</p>
      )}

      {more || canWrite ? (
        <div className="flex flex-wrap items-center gap-1 border-t border-border pt-1">
          {more ? (
            <Link to="/aufgaben" className={cn(rowLink, 'text-sm font-semibold text-muted-foreground')}>
              {t('tasks.tile.all')}
            </Link>
          ) : null}
          {canWrite ? (
            <Link to="/aufgaben?neu=aufgabe" className={cn(rowLink, 'ml-auto text-sm font-semibold')}>
              <Plus aria-hidden className="size-4 text-mod-tasks" />
              {t('tasks.tile.new')}
            </Link>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
