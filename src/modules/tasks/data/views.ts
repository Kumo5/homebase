import type { HouseholdMember } from '@/shared/household/households';
import { addDays, daysBetween, mondayOf, toDay } from '@/shared/lib/days';
import { effectiveDue, liveCompletions, nextInRotation, type ActiveMembers } from './due';
import { dutyOn } from './duty';
import type { CategoryRow, CompletionRow, DutyRow, TaskRow } from './tables';

/** Ansichten der Aufgaben: reine Berechnungen aus den lokalen Zeilen (ohne Datenbank, gut testbar) */

/**
 * Ab wann darf ein errechneter Termin liegen? Ab heute, aber nach dem zuletzt abgehakten: Wer nur den Rhythmus ändert,
 * soll die Aufgabe nicht für einen schon erledigten Tag noch einmal bekommen.
 */
export function earliestDue(task: Pick<TaskRow, 'id' | 'due_on'> | null, completions: readonly CompletionRow[], today: string): string {
  let earliest = today;
  for (const c of completions) {
    if (!task || c.deleted_at || c.task_id !== task.id || !c.due_on) continue;
    // Von Hand vor einen erledigten Termin gestellt: Dann zählt der spätere nicht
    if (task.due_on && c.due_on >= task.due_on) continue;
    if (c.due_on >= earliest) earliest = addDays(c.due_on, 1);
  }
  return earliest;
}

/** `due_on` und `assigned_to` sind hier der wirksame Termin und wer dann dran ist (due.ts) */
export type TaskView = TaskRow & {
  /** zuständig; null = niemand (auch wenn die Person nicht mehr dabei oder nur noch Gast ist) */
  assignee: HouseholdMember | null;
  /** Niemand eingetragen, `assignee` kommt aus dem Wochendienst. Wird nie in die Aufgabe gespeichert. */
  onDuty: boolean;
  /** mir zugeteilt oder nur für mich */
  mine: boolean;
  /** reihum: wer danach dran ist; null = nicht reihum (oder nur noch eine Person übrig) */
  nextUp: HouseholdMember | null;
  /** null = ohne Kategorie (auch wenn sie gelöscht wurde) */
  category: CategoryRow | null;
  done: boolean;
};

export type DoneView = {
  completion: CompletionRow;
  task: TaskView;
  /** wer abgehakt hat; null = Mitglied dieses Geräts unbekannt */
  by: string | null;
  byMe: boolean;
  /** reihum: Name der eingeteilten Person, wenn jemand anderes eingesprungen ist */
  insteadOf: string | null;
  /** Nur das jüngste Häkchen einer Aufgabe lässt sich zurücknehmen */
  canReopen: boolean;
};

/** Wer kann zuständig sein? Alle aktiven Mitglieder außer Gästen (Gäste dürfen nichts abhaken) */
export function assignableMembers(members: readonly HouseholdMember[]): HouseholdMember[] {
  return members.filter((m) => !m.former && m.role !== 'guest');
}

/** Wochendienst des Haushalts und der heutige Tag */
export type DutyNow = { duty: DutyRow | null; today: string };

/** Wer hat für einen Termin Wochendienst? Überfälliges und Undatiertes gehört der Person, die jetzt dran ist. */
export function dutyFor({ duty, today }: DutyNow, dueOn: string | null, active: ActiveMembers): string | null {
  return dutyOn(duty, dueOn && dueOn > today ? dueOn : today, active);
}

/** Sichtbare Aufgaben. Fremdes Privates kommt nie vom Server; der Filter hier ist nur die zweite Sicherung. */
export function toTaskViews(
  tasks: readonly TaskRow[],
  completions: readonly CompletionRow[],
  members: readonly HouseholdMember[],
  userId: string,
  /** nicht gelöschte Kategorien */
  categories: readonly CategoryRow[] = [],
  week: DutyNow | null = null,
): TaskView[] {
  const live = liveCompletions(completions);
  const byId = new Map(assignableMembers(members).map((m) => [m.id, m]));
  const active = new Set(byId.keys());
  const categoryById = new Map(categories.map((c) => [c.id, c]));
  return tasks
    .filter((t) => !t.deleted_at && !t.moved_to_private && (t.visibility === 'household' || t.created_by === userId))
    .map((t) => {
      const now = effectiveDue(t, live, active);
      const category = (t.category_id && categoryById.get(t.category_id)) || null;
      const entered = (now.assigned_to && byId.get(now.assigned_to)) || null;
      const onDuty = !entered && week && t.visibility === 'household' && category?.cleaning_area ? dutyFor(week, now.due_on, active) : null;
      const assignee = entered ?? (onDuty ? byId.get(onDuty)! : null);
      const next = t.rotation && entered ? nextInRotation(t.rotation, entered.id, active) : null;
      return {
        ...t,
        ...now,
        assignee,
        onDuty: Boolean(onDuty),
        mine: t.visibility === 'private' || Boolean(assignee?.isMe),
        nextUp: next && next !== assignee?.id ? byId.get(next)! : null,
        category,
      };
    });
}

export function openTasks(views: readonly TaskView[]): TaskView[] {
  return views.filter((t) => !t.done);
}

/** Datum, dann Uhrzeit (ohne Uhrzeit zuletzt), dann Reihenfolge des Anlegens; ohne Datum ganz hinten */
export function compareTasks(a: TaskRow, b: TaskRow): number {
  return (
    (a.due_on ?? '9999').localeCompare(b.due_on ?? '9999') ||
    (a.due_time ?? '99').localeCompare(b.due_time ?? '99') ||
    a.created_at.localeCompare(b.created_at) ||
    a.id.localeCompare(b.id)
  );
}

export const TASK_VIEWS = ['heute', 'alle', 'erledigt'] as const;
export type TaskViewName = (typeof TASK_VIEWS)[number];

export type GroupKey = 'overdue' | 'today' | 'tomorrow' | 'week' | 'later' | 'undated';
export type TaskGroup = { key: GroupKey; tasks: TaskView[] };

export function groupKeyOf(dueOn: string | null, today: string): GroupKey {
  if (!dueOn) return 'undated';
  const days = daysBetween(today, dueOn);
  if (days < 0) return 'overdue';
  if (days === 0) return 'today';
  if (days === 1) return 'tomorrow';
  return days <= 7 ? 'week' : 'later';
}

const GROUPS: Record<Exclude<TaskViewName, 'erledigt'>, GroupKey[]> = {
  heute: ['overdue', 'today'],
  alle: ['overdue', 'today', 'tomorrow', 'week', 'later', 'undated'],
};

export function groupTasks(open: readonly TaskView[], view: Exclude<TaskViewName, 'erledigt'>, today: string): TaskGroup[] {
  const sorted = [...open].sort(compareTasks);
  return GROUPS[view]
    .map((key) => ({ key, tasks: sorted.filter((t) => groupKeyOf(t.due_on, today) === key) }))
    .filter((g) => g.tasks.length > 0);
}

function contains(text: string, search: string): boolean {
  return text.toLocaleLowerCase('de').includes(search.trim().toLocaleLowerCase('de'));
}

/** Suche in Titel und Notiz, bei Putzaufgaben auch im Namen des Bereichs („Bad“ findet alles im Bad) */
export function matchesSearch(task: TaskView, search: string): boolean {
  return contains(`${task.title}\n${task.notes ?? ''}\n${isCleaning(task) ? task.category!.name : ''}`, search);
}

/** Zwei Bereiche der App teilen sich die Tabellen: Was zu einem Raum gehört, steht nur im Putzplan */
export type TaskTab = 'todos' | 'putzplan';

export function isCleaning(task: Pick<TaskView, 'category'>): boolean {
  return Boolean(task.category?.cleaning_area);
}

export const tabOf = (task: Pick<TaskView, 'category'>): TaskTab => (isCleaning(task) ? 'putzplan' : 'todos');

export const inTab = (tasks: readonly TaskView[], tab: TaskTab) => tasks.filter((task) => tabOf(task) === tab);

/** Treffer eines Bereichs: Offenes nach Termin, dazu Erledigtes (je Aufgabe nur das letzte Häkchen) */
export function searchTab(views: readonly TaskView[], done: readonly DoneView[], tab: TaskTab, search: string) {
  const hit = (task: TaskView) => tabOf(task) === tab && matchesSearch(task, search);
  return {
    open: openTasks(views).filter(hit),
    done: done.filter((d) => d.task.done && d.canReopen && hit(d.task)),
  };
}

/** Erledigtes, das Neueste zuerst. `names`: Mitgliedschaft → Anzeigename, auch von Ausgetretenen */
export function doneViews(
  views: readonly TaskView[],
  completions: readonly CompletionRow[],
  names: ReadonlyMap<string, string>,
  myMembershipId: string | null,
): DoneView[] {
  const tasks = new Map(views.map((t) => [t.id, t]));
  const live = completions
    .filter((c) => !c.deleted_at && tasks.has(c.task_id))
    .sort((a, b) => Date.parse(b.completed_at) - Date.parse(a.completed_at) || a.id.localeCompare(b.id));
  const latest = new Map<string, CompletionRow>();
  for (const c of live) {
    const known = latest.get(c.task_id);
    if (c.due_on && (!known || c.due_on > known.due_on!)) latest.set(c.task_id, c);
  }
  return live.map((completion) => ({
    completion,
    task: tasks.get(completion.task_id)!,
    by: names.get(completion.completed_by) ?? null,
    byMe: completion.completed_by === myMembershipId,
    insteadOf:
      completion.assigned_to && completion.assigned_to !== completion.completed_by
        ? (names.get(completion.assigned_to) ?? null)
        : null,
    // einmalig: das eine Häkchen ohne Termin; Einträge von früher (als sie sich noch wiederholte) bleiben Verlauf
    canReopen: tasks.get(completion.task_id)!.recurrence
      ? latest.get(completion.task_id) === completion
      : completion.due_on === null,
  }));
}

export function doneDay(done: DoneView): string {
  return toDay(new Date(done.completion.completed_at));
}

/** Filter nach Kategorie (Adresse `?kategorie=`); null = alle */
export type CategoryFilter = 'ohne' | (string & {}) | null;

/** Gibt es die Kategorie nicht (mehr), gilt wieder „alle“ */
export function validCategoryFilter(value: string | null, categories: readonly CategoryRow[]): CategoryFilter {
  return value === 'ohne' || categories.some((c) => c.id === value) ? value : null;
}

export function matchesCategory(task: TaskView, filter: CategoryFilter): boolean {
  return !filter || (filter === 'ohne' ? !task.category : task.category?.id === filter);
}

export type CleaningTask = { task: TaskView; last: CompletionRow | null };
/** `last`: letztes Häkchen im ganzen Bereich, auch von Aufgaben, die nicht mehr offen sind */
export type CleaningArea = { area: CategoryRow; tasks: CleaningTask[]; last: CompletionRow | null };

/** Putzplan: je Bereich die offenen Aufgaben (Dringendes zuerst) und wann sie zuletzt erledigt wurden */
export function cleaningPlan(
  open: readonly TaskView[],
  completions: readonly CompletionRow[],
  categories: readonly CategoryRow[],
  all: readonly TaskView[] = open,
): CleaningArea[] {
  const last = new Map<string, CompletionRow>();
  for (const c of completions) {
    const known = last.get(c.task_id);
    if (!c.deleted_at && (!known || Date.parse(c.completed_at) > Date.parse(known.completed_at))) last.set(c.task_id, c);
  }
  return categories
    .filter((c) => c.cleaning_area)
    .map((area) => ({
      area,
      last: all
        .filter((t) => t.category?.id === area.id)
        .map((t) => last.get(t.id) ?? null)
        .reduce((a, b) => (a && (!b || Date.parse(a.completed_at) >= Date.parse(b.completed_at)) ? a : b), null),
      tasks: open
        .filter((t) => t.category?.id === area.id)
        .sort(compareTasks)
        .map((task) => ({ task, last: last.get(task.id) ?? null })),
    }));
}


/** Kachel: fällige Aufgaben (überfällig + heute), die mir oder niemandem zugeteilt sind */
export function tileTasks(open: readonly TaskView[], today: string): TaskView[] {
  return open.filter((t) => t.due_on && t.due_on <= today && (t.mine || !t.assignee)).sort(compareTasks);
}

/** Widget in Groß: was anderen zugeteilt ist */
export const othersTasks = (open: readonly TaskView[]): TaskView[] => open.filter((t) => !t.mine && t.assignee).sort(compareTasks);

/** Was die größeren Kacheln neben „Heute“ zeigen: wie die kleine nur, was mir oder niemandem zugeteilt ist */
export function tileAhead(open: readonly TaskView[], today: string, large: boolean) {
  const rest = open.filter((t) => (t.mine || !t.assignee) && (!t.due_on || t.due_on > today)).sort(compareTasks);
  return {
    week: rest.filter((t) => t.due_on && t.due_on <= addDays(today, 7)),
    undated: large ? rest.filter((t) => !t.due_on) : [],
  };
}

/** „Diese Woche“ im Putzplan: Überfälliges, dann bis Sonntag, was alle angeht; `mine` = davon meins oder niemandes (Zahl am Symbol, „noch 2 offen“) */
export function cleaningWeek(open: readonly TaskView[], today: string) {
  const sunday = addDays(mondayOf(today), 6);
  const week = inTab(open, 'putzplan').filter((t) => t.due_on && t.due_on <= sunday).sort(compareTasks);
  return {
    overdue: week.filter((t) => t.due_on! < today),
    rest: week.filter((t) => t.due_on! >= today),
    mine: week.filter((t) => t.mine || !t.assignee),
  };
}
