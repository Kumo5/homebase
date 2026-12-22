import { useId } from 'react';
import { Link } from 'react-router';
import { ChevronRight, ListTodo, Lock, Plus, SprayCan } from 'lucide-react';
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
import { isCleaning, tileTasks, type TaskView } from '../data/views';
import { tasksCheckbox } from './TaskItem';

const rowLink =
  'flex min-h-11 items-center gap-3 rounded-lg px-3 transition-colors hover:bg-muted/60 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none';

const footerLink = cn(rowLink, 'gap-2 text-sm font-semibold');

/**
 * Kachel „Aufgaben“ (Regel in docs/DESIGN.md): bis zu 5 fällige Aufgaben, die mir oder niemandem zugeteilt sind,
 * direkt abhakbar, Tipp öffnet sie. Roter Punkt = überfällig, keine Zahlen. Eigenes Privates trägt ein Schloss;
 * Privates der anderen kommt gar nicht erst auf dieses Gerät. Jede Zeile öffnet den Reiter, in dem die Aufgabe steht;
 * die Überschrift den zuletzt benutzten.
 */
export default function TasksTile() {
  const { db, userId, householdId, canWrite } = useData();
  const data = useTasks();
  const today = useToday();
  const titleId = useId();
  if (!data) return <div className="h-32 rounded-2xl border border-border bg-card" aria-hidden />;
  const { tasks, more } = tileTasks(data.open, today);

  const linkTo = (task: TaskView) =>
    `/aufgaben?ansicht=${isCleaning(task) ? 'putzplan' : 'heute'}${canWrite ? `&aufgabe=${task.id}` : ''}`;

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
              <Link to={linkTo(task)} className={cn(rowLink, 'min-w-0 flex-1')}>
                <span className="min-w-0 flex-1 py-2 [overflow-wrap:anywhere]">
                  {task.title}
                  {isCleaning(task) ? <span className="block text-sm text-muted-foreground">{task.category!.name}</span> : null}
                </span>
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

      {more ? <p className="px-3 pb-1 text-sm text-muted-foreground">{t('tasks.tile.more')}</p> : null}

      <div className="flex flex-wrap items-center border-t border-border pt-1">
        <Link to="/aufgaben?ansicht=heute" className={cn(footerLink, 'text-muted-foreground')}>
          <ListTodo aria-hidden className="size-4" />
          {t('tasks.tab.todos')}
        </Link>
        <Link to="/aufgaben?ansicht=putzplan" className={cn(footerLink, 'text-muted-foreground')}>
          <SprayCan aria-hidden className="size-4" />
          {t('tasks.plan.title')}
        </Link>
        {canWrite ? (
          <Link to="/aufgaben?ansicht=heute&neu=aufgabe" aria-label={t('tasks.tile.new')} className={cn(footerLink, 'ml-auto')}>
            <Plus aria-hidden className="size-4 text-mod-tasks" />
            {t('tasks.tile.newShort')}
          </Link>
        ) : null}
      </div>
    </section>
  );
}
