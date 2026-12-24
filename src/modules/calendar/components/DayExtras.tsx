import { SquareDashed } from 'lucide-react';
import { TaskItem, tasksCheckbox, type TaskEntry } from '@/modules/tasks/api';
import { t } from '@/shared/i18n';
import { holidayLabel, type Holiday } from '@/shared/lib/holidays';
import { cn } from '@/shared/lib/utils';
import { Checkbox } from '@/shared/ui/checkbox';
import { colorClasses } from '@/shared/ui/colors';

/** Was der Kalender neben den Terminen an einem Tag zeigt: Aufgaben (mit Putzplan) und Feiertage */
export type DayExtras = {
  /** Aufgaben in [from, to] je Tag; leer, wenn sie ausgeblendet sind */
  tasksIn: (from: string, to: string) => ReadonlyMap<string, readonly TaskEntry[]>;
  holiday: (day: string) => Holiday | null;
  /** fehlen bei Gästen */
  onComplete?: (entry: TaskEntry) => void;
  onOpenTask?: (entry: TaskEntry) => void;
};

export const NO_TASKS: readonly TaskEntry[] = [];
const nothing = () => undefined;

/** Farbe der Feiertage: rot wie im Wandkalender */
export const holidayText = colorClasses('rot').text;

export function HolidayName({ holiday, className }: { holiday: Holiday; className?: string }) {
  return <span className={cn('text-sm font-medium [overflow-wrap:anywhere]', holidayText, className)}>{holidayLabel(holiday)}</span>;
}

/** Zeilen für Aufgaben, stehen in derselben Karte unter den Terminen */
export function TaskRows({ entries, today, showAssignee, extras }: { entries: readonly TaskEntry[]; today: string; showAssignee: boolean; extras: DayExtras }) {
  return entries.map((entry) => (
    <TaskItem
      key={entry.key}
      task={entry.task}
      today={today}
      // Der Tag steht schon darüber, nur bei Überfälligem ist der Termin neu
      hideDate={!entry.overdue}
      preview={entry.preview}
      showAssignee={showAssignee}
      readOnly={!extras.onComplete}
      onComplete={() => extras.onComplete?.(entry)}
      onEdit={extras.onOpenTask ? () => extras.onOpenTask?.(entry) : nothing}
    />
  ));
}

/** Aufgabe im schmalen Kopf einer Wochenspalte: Kästchen und Titel */
export function TaskChip({ entry, extras }: { entry: TaskEntry; extras: DayExtras }) {
  const { task, preview, overdue } = entry;
  const title = <span className="line-clamp-3 py-0.5 hyphens-auto [overflow-wrap:anywhere]">{task.title}</span>;
  const spoken = [task.title, preview ? t('calendar.tasks.preview') : null, overdue ? t('tasks.overdueHint') : null].filter(Boolean).join(', ');
  return (
    <div title={spoken} className={cn('flex min-h-11 items-center gap-2 rounded-md bg-mod-tasks/10 px-1.5 text-xs font-medium', preview && 'bg-transparent text-muted-foreground')}>
      {preview ? (
        <SquareDashed aria-hidden className="size-4 shrink-0" />
      ) : extras.onComplete ? (
        <Checkbox
          checked={false}
          onCheckedChange={() => extras.onComplete?.(entry)}
          aria-label={t('tasks.check', { title: task.title })}
          className={cn(tasksCheckbox, 'size-5 after:-inset-3.5')}
        />
      ) : null}
      {extras.onOpenTask ? (
        <button
          type="button"
          onClick={() => extras.onOpenTask?.(entry)}
          aria-label={t('tasks.edit', { title: spoken })}
          className={cn('min-h-11 min-w-0 flex-1 rounded-md text-left focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none', overdue && 'text-destructive')}
        >
          {title}
        </button>
      ) : (
        <span className="min-w-0 flex-1 py-1">{title}</span>
      )}
    </div>
  );
}
