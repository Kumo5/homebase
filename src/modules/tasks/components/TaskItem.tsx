import type { ReactNode } from 'react';
import { Check, Lock, Repeat, UserRound } from 'lucide-react';
import { LOCALE, t } from '@/shared/i18n';
import { dayLabel, localToday } from '@/shared/lib/days';
import { cn } from '@/shared/lib/utils';
import { describeRecurrence, parseRecurrence } from '@/shared/recurrence/recurrence';
import { Checkbox } from '@/shared/ui/checkbox';
import type { DoneView, TaskView } from '../data/views';

/** Kästchen in der Akzentfarbe der Aufgaben (docs/DESIGN.md) */
export const tasksCheckbox =
  'data-checked:border-mod-tasks data-checked:bg-mod-tasks data-checked:text-on-accent focus-visible:ring-mod-tasks/40';

function Meta({ icon: Icon, label, children }: { icon: typeof Lock; label?: string; children: ReactNode }) {
  return (
    <span className="inline-flex min-w-0 items-center gap-1">
      <Icon aria-hidden className="size-3.5 shrink-0" />
      {label ? <span className="sr-only">{label}: </span> : null}
      <span className="[overflow-wrap:anywhere]">{children}</span>
    </span>
  );
}

/** Zeile unter dem Titel: Termin, Uhrzeit, Wiederholung, zuständig, privat */
export function TaskMeta({ task, today, hideDate, showAssignee }: { task: TaskView; today: string; hideDate?: boolean; showAssignee: boolean }) {
  const overdue = task.due_on !== null && task.due_on < today;
  const rule = parseRecurrence(task.recurrence);
  const when = [
    task.due_on && !hideDate ? dayLabel(task.due_on, today) : null,
    task.due_time ? t('tasks.time', { time: task.due_time.slice(0, 5) }) : null,
  ].filter(Boolean);
  const isPrivate = task.visibility === 'private';
  if (!when.length && !rule && !isPrivate && !(showAssignee && task.assignee)) return null;
  return (
    <span className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-sm text-muted-foreground">
      {when.length ? (
        <span className={cn('tabular-nums', overdue && 'font-medium text-destructive')}>
          {when.join(', ')}
          {overdue ? <span className="sr-only">, {t('tasks.overdueHint')}</span> : null}
        </span>
      ) : null}
      {rule ? <Meta icon={Repeat}>{describeRecurrence(rule)}</Meta> : null}
      {showAssignee && task.assignee ? (
        <Meta icon={UserRound} label={t('tasks.assigned')}>
          {task.assignee.isMe ? t('tasks.you') : (task.assignee.name ?? t('members.unnamed'))}
        </Meta>
      ) : null}
      {isPrivate ? <Meta icon={Lock}>{t('tasks.private')}</Meta> : null}
    </span>
  );
}

export function TaskItem({
  task,
  today,
  hideDate,
  showAssignee,
  readOnly,
  onComplete,
  onEdit,
}: {
  task: TaskView;
  today: string;
  hideDate?: boolean;
  showAssignee: boolean;
  readOnly: boolean;
  onComplete: (task: TaskView) => void;
  onEdit: (task: TaskView) => void;
}) {
  const text = (
    <span className="min-w-0 flex-1">
      <span className="block [overflow-wrap:anywhere]">{task.title}</span>
      <TaskMeta task={task} today={today} hideDate={hideDate} showAssignee={showAssignee} />
      {task.notes ? (
        <span className={cn('mt-0.5 block text-sm [overflow-wrap:anywhere] text-muted-foreground', readOnly ? 'whitespace-pre-line' : 'line-clamp-2')}>
          {task.notes}
        </span>
      ) : null}
    </span>
  );
  // Gäste sehen alles, können aber nichts abhaken oder öffnen (deshalb steht die Notiz hier ganz)
  if (readOnly) return <li className="flex min-h-12 items-center px-4 py-2">{text}</li>;
  return (
    <li className="flex min-h-12 items-center gap-1 pl-4">
      <Checkbox
        checked={false}
        onCheckedChange={() => onComplete(task)}
        aria-label={t('tasks.check', { title: task.title })}
        className={tasksCheckbox}
      />
      <button
        type="button"
        onClick={() => onEdit(task)}
        aria-label={t('tasks.edit', { title: task.title })}
        className="flex min-h-12 min-w-0 flex-1 items-center rounded-lg py-2 pr-4 pl-3 text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        {text}
      </button>
    </li>
  );
}

const timeFormat = new Intl.DateTimeFormat(LOCALE, { hour: '2-digit', minute: '2-digit' });

export function DoneItem({ done, readOnly, onReopen }: { done: DoneView; readOnly: boolean; onReopen: (done: DoneView) => void }) {
  const { completion, task } = done;
  const time = timeFormat.format(new Date(completion.completed_at));
  return (
    <li className="flex min-h-12 items-center gap-4 px-4 py-2">
      {done.canReopen && !readOnly ? (
        <Checkbox checked onCheckedChange={() => onReopen(done)} aria-label={t('tasks.uncheck', { title: task.title })} className={tasksCheckbox} />
      ) : (
        <Check aria-hidden className="mx-1 size-4 shrink-0 text-muted-foreground" />
      )}
      <span className="min-w-0 flex-1">
        <span className="block [overflow-wrap:anywhere] text-muted-foreground line-through decoration-1">{task.title}</span>
        <span className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-sm text-muted-foreground">
          <span>{t('tasks.done.by', { name: done.byMe ? t('tasks.you') : (done.by ?? t('members.former')), time })}</span>
          {completion.due_on ? <span>{t('tasks.done.due', { date: dayLabel(completion.due_on, localToday()) })}</span> : null}
          {task.visibility === 'private' ? <Meta icon={Lock}>{t('tasks.private')}</Meta> : null}
        </span>
      </span>
    </li>
  );
}
