import { TaskItem, type TaskEntry } from '@/modules/tasks/api';
import { holidayLabel, type Holiday } from '@/shared/lib/holidays';
import { cn } from '@/shared/lib/utils';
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
