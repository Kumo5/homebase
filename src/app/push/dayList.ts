import { calendarRows, todaysEvents } from '@/modules/calendar/data/occurrences';
import type { ChangeRow, EventRow } from '@/modules/calendar/data/tables';
import { financeAddress } from '@/modules/finance/api';
import { visibleEntries } from '@/modules/finance/data/hooks';
import type { FinanceRow } from '@/modules/finance/data/tables';
import { readStock } from '@/modules/pantry/api';
import { dishAddress } from '@/modules/recipes/api';
import { dishLines, type DishLine } from '@/modules/recipes/data/dishLines';
import type { MealRow, RecipeRow } from '@/modules/recipes/data/tables';
import { taskAddress } from '@/modules/tasks/api';
import { activeCategories } from '@/modules/tasks/data/categories';
import { dutyOn } from '@/modules/tasks/data/duty';
import type { CategoryRow, CompletionRow, DutyRow, TaskRow } from '@/modules/tasks/data/tables';
import { assignableMembers, inTab, openTasks, tileTasks, toTaskViews, type TaskView } from '@/modules/tasks/data/views';
import type { HomebaseDB } from '@/shared/db/database';
import { householdMembers, type HouseholdMember, type MyHousehold } from '@/shared/household/households';
import { t } from '@/shared/i18n';
import { addDays, mondayOf } from '@/shared/lib/days';
import type { PushKind, PushSettings } from '@/shared/push/settings';

/**
 * „Dein Tag“: alles, was der tägliche Überblick meint, ungekürzt und aus den Daten auf dem Gerät. Was dazugehört, entscheiden day.ts und
 * homebase.push_read (0028); dayList.test.ts vergleicht beide.
 */
export type DayEntry = {
  key: string;
  householdId: string;
  /** vorn und fett, z. B. „18:30“ */
  lead?: string;
  title: string;
  note?: string;
  private: boolean;
  to: string;
};
export type DaySection = { kind: PushKind; entries: DayEntry[] };

/** Ein Haushalt aus der lokalen Datenbank */
export type DayRows = {
  household: Pick<MyHousehold, 'id' | 'role'>;
  members: HouseholdMember[];
  events: EventRow[];
  changes: ChangeRow[];
  tasks: TaskRow[];
  completions: CompletionRow[];
  categories: CategoryRow[];
  duty: DutyRow | null;
  dishes: DishLine[];
  stock: { id: string; name: string; expires_on: string }[];
  finance: FinanceRow[];
};

export async function readDay(db: HomebaseDB, userId: string, household: DayRows['household'], day: string): Promise<DayRows> {
  const rows = (table: string) => db.rows(table).where('household_id').equals(household.id).toArray();
  const [members, events, changes, tasks, completions, categories, duty, meals, recipes, stock, finance] = await Promise.all([
    householdMembers(db, household.id, userId),
    rows('calendar_events'),
    rows('calendar_event_changes'),
    rows('tasks'),
    rows('task_completions'),
    rows('task_categories'),
    db.rows('cleaning_duty').get(household.id),
    rows('meal_plan_entries'),
    rows('recipes'),
    readStock(db, household.id),
    household.role === 'guest' ? [] : rows('finance_entries'),
  ]);
  const expiring = stock.filter((s) => s.expires_on === day || s.expires_on === addDays(day, 3));
  const items = await db.rows('items').bulkGet(expiring.map((s) => s.item_id));
  return {
    household,
    members,
    events: events as EventRow[],
    changes: changes as ChangeRow[],
    tasks: tasks as TaskRow[],
    completions: completions as CompletionRow[],
    categories: activeCategories(categories as CategoryRow[]),
    duty: (duty as DutyRow | undefined) ?? null,
    dishes: dishLines(meals as MealRow[], recipes as RecipeRow[]).get(day) ?? [],
    stock: expiring.flatMap((s, i) => (items[i] ? [{ id: s.id, name: String(items[i].name), expires_on: s.expires_on! }] : [])),
    finance: visibleEntries(finance as FinanceRow[], userId),
  };
}

const shortDay = (day: string) => `${Number(day.slice(8))}.${Number(day.slice(5, 7))}.`;

export function dayList(households: readonly DayRows[], userId: string, day: string, settings: Pick<PushSettings, 'muted_kinds' | 'muted_households'>): DaySection[] {
  const shown = households.filter((h) => !settings.muted_households.includes(h.household.id));
  const events = todaysEvents(calendarRows(shown.flatMap((h) => h.events), shown.flatMap((h) => h.changes), userId), day);
  const open: TaskView[] = [];
  const duty: DayEntry[] = [];
  for (const h of shown) {
    const person = dutyOn(h.duty, day, new Set(assignableMembers(h.members).map((m) => m.id)));
    // Wie in der Meldung nur am Montag
    if (mondayOf(day) === day && h.members.some((m) => m.isMe && m.id === person)) {
      duty.push({ key: `duty:${h.household.id}`, householdId: h.household.id, title: t('day.duty'), private: false, to: '/putzplan' });
    }
    open.push(...openTasks(toTaskViews(h.tasks, h.completions, h.members, userId, h.categories, { duty: h.duty, today: day })));
  }
  const ofTask = (task: TaskView): DayEntry => ({
    key: task.id,
    householdId: task.household_id,
    lead: task.due_on === day ? task.due_time?.slice(0, 5) : undefined,
    title: task.title,
    note: task.due_on! < day ? t('day.overdue', { day: shortDay(task.due_on!) }) : undefined,
    private: task.visibility === 'private',
    to: taskAddress(task),
  });
  const sections: DaySection[] = [
    {
      kind: 'calendar',
      entries: events.map((e) => ({
        key: e.key,
        householdId: e.event.household_id,
        lead: e.start_time && e.starts_on === day ? e.start_time.slice(0, 5) : t('calendar.allDay'),
        title: e.title,
        private: e.event.visibility === 'private',
        to: `/kalender?termin=${e.event.id}&tag=${e.originalOn}`,
      })),
    },
    { kind: 'tasks', entries: tileTasks(inTab(open, 'todos'), day).map(ofTask) },
    { kind: 'cleaning', entries: [...duty, ...tileTasks(inTab(open, 'putzplan'), day).map(ofTask)] },
    {
      kind: 'recipes',
      entries: shown.flatMap((h) =>
        h.dishes.filter((d) => !d.cooked).map((d) => ({ key: d.key, householdId: h.household.id, title: d.title, private: false, to: dishAddress(d) })),
      ),
    },
    {
      kind: 'pantry',
      entries: shown
        .flatMap((h) => h.stock.map((s) => ({ ...s, householdId: h.household.id })))
        .sort((a, b) => a.expires_on.localeCompare(b.expires_on) || a.name.localeCompare(b.name, 'de'))
        .map((s) => ({
          key: s.id,
          householdId: s.householdId,
          title: s.name,
          note: s.expires_on === day ? t('day.expires.today') : t('day.expires', { day: shortDay(s.expires_on) }),
          private: false,
          to: `/vorrat?posten=${s.id}`,
        })),
    },
    {
      kind: 'finance',
      entries: shown
        .filter((h) => h.household.role !== 'guest')
        .flatMap((h) => h.finance)
        .filter((f) => f.kind === 'expense' && [addDays(day, 7), addDays(day, 30)].includes(f.cancel_by ?? '') && (!f.ends_on || f.ends_on >= f.cancel_by!))
        .sort((a, b) => a.cancel_by!.localeCompare(b.cancel_by!) || a.title.localeCompare(b.title, 'de'))
        .map((f) => ({
          key: f.id,
          householdId: f.household_id,
          title: f.title,
          note: t('day.cancel', { day: shortDay(f.cancel_by!) }),
          private: f.visibility === 'private',
          to: financeAddress(f.id),
        })),
    },
  ];
  return sections.filter((s) => s.entries.length > 0 && !settings.muted_kinds.includes(s.kind));
}
