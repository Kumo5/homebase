import { ListTodo, Plus } from 'lucide-react';
import { reportError, toUserMessage } from '@/shared/errors/errors';
import { t } from '@/shared/i18n';
import { cn } from '@/shared/lib/utils';
import { useToday } from '@/shared/lib/useToday';
import { dayLabel } from '@/shared/lib/days';
import type { TileProps } from '@/shared/modules/types';
import { useData } from '@/shared/sync/DataProvider';
import { Checkbox } from '@/shared/ui/checkbox';
import { HomeTile, HomeTileSkeleton, TileAction, TileDot, TileFrame, TileLink, TileLock, TileSection, TileSections, TileText, type TileRoom } from '@/shared/ui/home-tile';
import { notify } from '@/shared/ui/notify';
import { useTasks } from '../data/hooks';
import { completeTask } from '../data/repository';
import { isCleaning, tileAhead, tileTasks, type TaskView } from '../data/views';
import { tasksCheckbox } from './TaskItem';

/**
 * Kachel „Aufgaben“ (Regel in docs/DESIGN.md): fällige Aufgaben, die mir oder niemandem zugeteilt sind,
 * direkt abhakbar, Tipp öffnet sie. Roter Punkt = überfällig, keine Zahlen. Eigenes Privates trägt ein Schloss;
 * Privates der anderen kommt gar nicht erst auf dieses Gerät. Jede Zeile öffnet den Reiter, in dem die Aufgabe steht;
 * die Überschrift den zuletzt benutzten. Breit zeigt daneben die nächsten sieben Tage, Groß dazu Putzplan und Aufgaben ohne Datum.
 */
export default function TasksTile({ size }: TileProps) {
  const { db, userId, householdId, canWrite } = useData();
  const data = useTasks();
  const today = useToday();
  if (!data) return <HomeTileSkeleton size={size} />;

  const linkTo = (task: TaskView) =>
    `/aufgaben?ansicht=${isCleaning(task) ? 'putzplan' : !task.due_on ? 'alle' : task.due_on > today ? 'demnaechst' : 'heute'}${canWrite ? `&aufgabe=${task.id}` : ''}`;

  function complete(task: TaskView) {
    completeTask(db, { userId, householdId }, task.id, task.due_on).catch((error: unknown) => {
      reportError(error, 'Aufgabe abhaken');
      notify.error(toUserMessage(error));
    });
  }

  const head = {
    title: t('module.tasks'),
    icon: ListTodo,
    accent: 'tasks',
    to: '/aufgaben',
    footer: (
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
    ),
  } as const;

  const line = (task: TaskView, sub: string | null) => (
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
        <TileText sub={sub}>{task.title}</TileText>
        {task.visibility === 'private' ? <TileLock label={t('tasks.private')} /> : null}
        {task.due_on && task.due_on < today ? <TileDot color="red" label={t('tasks.overdueHint')} /> : null}
      </TileLink>
    </div>
  );
  const area = (task: TaskView) => (isCleaning(task) ? task.category!.name : null);
  const due = tileTasks(data.open, today);

  if (size === 'small') {
    return (
      <HomeTile {...head} label={t('tasks.tile.due')} items={due} itemKey={(task) => task.id} empty={t('tasks.tile.none')} more="/aufgaben">
        {(task) => line(task, area(task))}
      </HomeTile>
    );
  }

  const { week, plan, undated } = tileAhead(data.open, today, size === 'large');
  const section = (title: string, to: string, items: TaskView[], empty: string, sub: (task: TaskView) => string | null) => (room: TileRoom) => (
    <TileSection title={title} to={to} more={to} room={room} items={items} itemKey={(task) => task.id} empty={empty}>
      {(task) => line(task, sub(task))}
    </TileSection>
  );
  const day = (task: TaskView) => [task.due_on && dayLabel(task.due_on, today), area(task)].filter(Boolean).join(', ') || null;
  return (
    <TileFrame {...head} size={size}>
      <TileSections size={size}>
        {[
          section(t('tasks.tile.today'), '/aufgaben?ansicht=heute', due, t('tasks.tile.none'), area),
          section(t('tasks.tile.week'), '/aufgaben?ansicht=demnaechst', week, t('tasks.tile.noneWeek'), day),
          section(t('tasks.tile.plan'), '/aufgaben?ansicht=putzplan', plan, t('tasks.tile.nonePlan'), day),
          section(t('tasks.tile.undated'), '/aufgaben?ansicht=alle', undated, t('tasks.tile.noneUndated'), () => null),
        ]}
      </TileSections>
    </TileFrame>
  );
}
