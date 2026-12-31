import { MoneyRow, type MoneyEntry, type MoneyLine } from '@/modules/finance/api';
import { DishRow, type DishLine } from '@/modules/recipes/api';
import { TaskItem, type TaskEntry } from '@/modules/tasks/api';
import { holidayLabel, type Holiday } from '@/shared/lib/holidays';
import { cn } from '@/shared/lib/utils';
import { colorClasses } from '@/shared/ui/colors';

/** Was der Kalender neben den Terminen an einem Tag zeigt: Aufgaben (mit Putzplan), Gerichte, Abbuchungen, Fristen und Feiertage */
export type DayExtras = {
  /** Aufgaben in [from, to] je Tag; leer, wenn sie ausgeblendet sind */
  tasksIn: (from: string, to: string) => ReadonlyMap<string, readonly TaskEntry[]>;
  holiday: (day: string) => Holiday | null;
  /** Abbuchungen und Kündigungsfristen des Tages; leer bei Gästen und wenn ausgeblendet */
  money: (day: string) => readonly MoneyLine[];
  /** Tage damit in [from, to], aufsteigend */
  moneyDays: (from: string, to: string) => readonly string[];
  /** Geplante Gerichte des Tages; leer, wenn sie ausgeblendet sind */
  dishes: (day: string) => readonly DishLine[];
  /** Tage damit in [from, to], aufsteigend */
  dishDays: (from: string, to: string) => readonly string[];
  onOpenDish: (line: DishLine) => void;
  /** Private Einträge kennzeichnen? Im persönlichen Haushalt liest niemand mit */
  showPot: boolean;
  onOpenMoney: (entry: MoneyEntry) => void;
  /** fehlen bei Gästen */
  onComplete?: (entry: TaskEntry) => void;
  onOpenTask?: (entry: TaskEntry) => void;
};

export const NO_TASKS: readonly TaskEntry[] = [];
export const NO_MONEY: readonly MoneyLine[] = [];
export const NO_DISHES: readonly DishLine[] = [];
const nothing = () => undefined;

/** Farbe der Feiertage: rot wie im Wandkalender */
export const holidayText = colorClasses('rot').text;

export function HolidayName({ holiday, className }: { holiday: Holiday; className?: string }) {
  return <span className={cn('text-sm font-medium [overflow-wrap:anywhere]', holidayText, className)}>{holidayLabel(holiday)}</span>;
}

/** Zeilen aus den Finanzen, ganz unten in derselben Karte */
export const MoneyRows = ({ day, extras }: { day: string; extras: DayExtras }) =>
  extras.money(day).map((line) => <MoneyRow key={line.key} line={line} showPot={extras.showPot} onOpen={extras.onOpenMoney} />);

export const DishRows = ({ day, extras }: { day: string; extras: DayExtras }) => extras.dishes(day).map((line) => <DishRow key={line.key} line={line} onOpen={extras.onOpenDish} />);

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
