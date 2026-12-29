import { useEffect, useState, type ReactNode } from 'react';
import { Check, Lock, Repeat, SquareDashed, UserRound } from 'lucide-react';
import type { HouseholdMember } from '@/shared/household/households';
import { LOCALE, t } from '@/shared/i18n';
import { dayLabel, localToday } from '@/shared/lib/days';
import { cn } from '@/shared/lib/utils';
import { describeRecurrence, parseRecurrence, type Recurrence } from '@/shared/recurrence/recurrence';
import { Checkbox } from '@/shared/ui/checkbox';
import { colorClasses } from '@/shared/ui/colors';
import { doneDay, type DoneView, type TaskView } from '../data/views';
import { categoryIcon } from './categoryStyle';

/** Kästchen in der Akzentfarbe der Aufgaben (docs/DESIGN.md) */
export const tasksCheckbox =
  'data-checked:border-mod-tasks data-checked:bg-mod-tasks data-checked:text-on-accent focus-visible:ring-mod-tasks/40';

/** „Jede Woche (Di)“ bzw. „Alle 2 Wochen, ab Erledigung“ */
export function describeRepeat(rule: Recurrence, afterDone: boolean): string {
  const text = describeRecurrence(rule);
  return afterDone ? t('tasks.repeat.afterDone', { rule: text }) : text;
}

function Meta({ icon: Icon, label, tone, children }: { icon: typeof Lock; label?: string; tone?: string; children: ReactNode }) {
  return (
    <span className="inline-flex min-w-0 items-center gap-1">
      <Icon aria-hidden className={cn('size-3.5 shrink-0', tone)} />
      {label ? <span className="sr-only">{label}: </span> : null}
      <span className="[overflow-wrap:anywhere]">{children}</span>
    </span>
  );
}

/** Zeile unter dem Titel: Termin, Uhrzeit, Wiederholung, zuständig, Kategorie, privat */
export function TaskMeta({
  task,
  today,
  hideDate,
  hideCategory,
  showAssignee,
}: {
  task: TaskView;
  today: string;
  hideDate?: boolean;
  hideCategory?: boolean;
  showAssignee: boolean;
}) {
  const overdue = task.due_on !== null && task.due_on < today;
  const rule = parseRecurrence(task.recurrence);
  const when = [
    !task.due_on || hideDate
      ? null
      : rule && task.due_on > today
        ? t('tasks.nextTime', { date: dayLabel(task.due_on, today) })
        : dayLabel(task.due_on, today),
    task.due_time ? t('tasks.time', { time: task.due_time.slice(0, 5) }) : null,
  ].filter(Boolean);
  const isPrivate = task.visibility === 'private';
  const category = hideCategory ? null : task.category;
  if (!when.length && !rule && !category && !isPrivate && !(showAssignee && task.assignee)) return null;
  return (
    <span className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-sm text-muted-foreground">
      {when.length ? (
        <span className={cn('tabular-nums', overdue && 'font-medium text-destructive')}>
          {when.join(', ')}
          {overdue ? <span className="sr-only">, {t('tasks.overdueHint')}</span> : null}
        </span>
      ) : null}
      {rule ? <Meta icon={Repeat}>{describeRepeat(rule, task.repeat_mode === 'after_done')}</Meta> : null}
      {showAssignee && task.assignee ? (
        <Meta icon={UserRound} label={t('tasks.assigned')}>
          {task.nextUp
            ? t('tasks.assignedThen', { name: shortName(task.assignee), next: task.nextUp.isMe ? t('tasks.youLower') : shortName(task.nextUp) })
            : shortName(task.assignee)}
        </Meta>
      ) : null}
      {category ? (
        <Meta icon={categoryIcon(category.icon)} label={t('tasks.field.category')} tone={colorClasses(category.color).text}>
          {category.name}
        </Meta>
      ) : null}
      {isPrivate ? <Meta icon={Lock}>{t('tasks.private')}</Meta> : null}
    </span>
  );
}

const shortName = (m: HouseholdMember) => (m.isMe ? t('tasks.you') : (m.name ?? t('members.unnamed')));

export function TaskItem({
  task,
  today,
  hideDate,
  hideCategory,
  showAssignee,
  footer,
  preview,
  readOnly,
  onComplete,
  onEdit,
}: {
  task: TaskView;
  today: string;
  hideDate?: boolean;
  hideCategory?: boolean;
  showAssignee: boolean;
  /** Zusatzzeile (Putzplan: zuletzt erledigt) */
  footer?: string;
  /** spätere Wiederholung im Kalender: blass und noch nicht abhakbar */
  preview?: boolean;
  readOnly: boolean;
  onComplete: (task: TaskView) => void;
  onEdit: (task: TaskView) => void;
}) {
  // Der Haken ist sofort da, auch wenn die Aufgabe gleich danach verschwindet oder zum nächsten Termin springt
  const [ticked, setTicked] = useState(false);
  useEffect(() => {
    if (!ticked) return;
    const timer = window.setTimeout(() => setTicked(false), 350);
    return () => window.clearTimeout(timer);
  }, [ticked]);

  const text = (
    <span className="min-w-0 flex-1">
      <span className={cn('block [overflow-wrap:anywhere]', preview && 'text-muted-foreground')}>
        {task.title}
        {preview ? <span className="sr-only">, {t('calendar.tasks.preview')}</span> : null}
      </span>
      <TaskMeta task={task} today={today} hideDate={hideDate} hideCategory={hideCategory} showAssignee={showAssignee} />
      {footer ? <span className="mt-0.5 block text-sm text-muted-foreground">{footer}</span> : null}
      {task.notes ? (
        <span className={cn('mt-0.5 block text-sm [overflow-wrap:anywhere] text-muted-foreground', readOnly ? 'whitespace-pre-line' : 'line-clamp-2')}>
          {task.notes}
        </span>
      ) : null}
    </span>
  );
  // Gäste sehen alles, können aber nichts abhaken oder öffnen (deshalb steht die Notiz hier ganz)
  if (readOnly) return <li data-motion={task.id} className="flex min-h-12 items-center px-4 py-2">{text}</li>;
  return (
    <li data-motion={task.id} data-motion-ticked={ticked ? '' : undefined} className="flex min-h-12 items-center gap-1 pl-4">
      {preview ? (
        <SquareDashed aria-hidden className="size-6 shrink-0 text-muted-foreground" />
      ) : (
        <Checkbox
          checked={ticked}
          // Zweites Tippen auf den schon gesetzten Haken: nicht auch noch den nächsten Termin abhaken
          onCheckedChange={() => {
            if (ticked) return;
            setTicked(true);
            onComplete(task);
          }}
          aria-label={t('tasks.check', { title: task.title })}
          className={tasksCheckbox}
        />
      )}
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

/** `today`: Der Tag gehört dazu, wenn die Überschrift ihn nicht nennt */
export function DoneItem({ done, today, readOnly, onReopen }: { done: DoneView; today?: string; readOnly: boolean; onReopen: (done: DoneView) => void }) {
  const { completion, task } = done;
  const at = timeFormat.format(new Date(completion.completed_at));
  const time = today ? `${dayLabel(doneDay(done), today)}, ${at}` : at;
  return (
    <li data-motion={completion.id} data-motion-from={task.id} className="flex min-h-12 items-center gap-4 px-4 py-2">
      {done.canReopen && !readOnly ? (
        <Checkbox checked onCheckedChange={() => onReopen(done)} aria-label={t('tasks.uncheck', { title: task.title })} className={tasksCheckbox} />
      ) : (
        <Check aria-hidden className="mx-1 size-4 shrink-0 text-muted-foreground" />
      )}
      <span className="min-w-0 flex-1">
        <span className="block [overflow-wrap:anywhere] text-muted-foreground line-through decoration-1">{task.title}</span>
        <span className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-sm text-muted-foreground">
          <span>{t('tasks.done.by', { name: done.byMe ? t('tasks.you') : (done.by ?? t('members.former')), time })}</span>
          {done.insteadOf ? <span>{t('tasks.done.insteadOf', { name: done.insteadOf })}</span> : null}
          {completion.due_on ? <span>{t('tasks.done.due', { date: dayLabel(completion.due_on, localToday()) })}</span> : null}
          {task.visibility === 'private' ? <Meta icon={Lock}>{t('tasks.private')}</Meta> : null}
        </span>
      </span>
    </li>
  );
}
