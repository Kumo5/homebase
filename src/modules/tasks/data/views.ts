import type { HouseholdMember } from '@/shared/household/households';
import { daysBetween, toDay } from '@/shared/lib/days';
import { effectiveDue, liveCompletions } from './due';
import type { CompletionRow, TaskRow } from './tables';

/** Ansichten der Aufgaben: reine Berechnungen aus den lokalen Zeilen (ohne Datenbank, gut testbar) */

/** `due_on` ist hier der wirksame Termin (due.ts) */
export type TaskView = TaskRow & {
  /** zuständig; null = niemand (auch wenn die Person nicht mehr dabei oder nur noch Gast ist) */
  assignee: HouseholdMember | null;
  /** mir zugeteilt oder nur für mich */
  mine: boolean;
  done: boolean;
};

export type DoneView = {
  completion: CompletionRow;
  task: TaskView;
  /** wer abgehakt hat; null = Mitglied dieses Geräts unbekannt */
  by: string | null;
  byMe: boolean;
  /** Nur das jüngste Häkchen einer Aufgabe lässt sich zurücknehmen */
  canReopen: boolean;
};

/** Wer kann zuständig sein? Alle aktiven Mitglieder außer Gästen (Gäste dürfen nichts abhaken) */
export function assignableMembers(members: readonly HouseholdMember[]): HouseholdMember[] {
  return members.filter((m) => !m.former && m.role !== 'guest');
}

/** Sichtbare Aufgaben. Fremdes Privates kommt nie vom Server; der Filter hier ist nur die zweite Sicherung. */
export function toTaskViews(
  tasks: readonly TaskRow[],
  completions: readonly CompletionRow[],
  members: readonly HouseholdMember[],
  userId: string,
): TaskView[] {
  const live = liveCompletions(completions);
  const byId = new Map(assignableMembers(members).map((m) => [m.id, m]));
  return tasks
    .filter((t) => !t.deleted_at && !t.moved_to_private && (t.visibility === 'household' || t.created_by === userId))
    .map((t) => {
      const assignee = (t.assigned_to && byId.get(t.assigned_to)) || null;
      return { ...t, ...effectiveDue(t, live), assignee, mine: t.visibility === 'private' || Boolean(assignee?.isMe) };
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

export const TASK_VIEWS = ['heute', 'demnaechst', 'alle', 'erledigt'] as const;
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
  demnaechst: ['tomorrow', 'week', 'later'],
  alle: ['overdue', 'today', 'tomorrow', 'week', 'later', 'undated'],
};

export function groupTasks(open: readonly TaskView[], view: Exclude<TaskViewName, 'erledigt'>, today: string): TaskGroup[] {
  const sorted = [...open].sort(compareTasks);
  return GROUPS[view]
    .map((key) => ({ key, tasks: sorted.filter((t) => groupKeyOf(t.due_on, today) === key) }))
    .filter((g) => g.tasks.length > 0);
}

/** Suche in Titel und Notiz */
export function matchesSearch(task: TaskRow, search: string): boolean {
  const text = search.trim().toLocaleLowerCase('de');
  return !text || `${task.title}\n${task.notes ?? ''}`.toLocaleLowerCase('de').includes(text);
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
    // einmalig: das eine Häkchen ohne Termin; Einträge von früher (als sie sich noch wiederholte) bleiben Verlauf
    canReopen: tasks.get(completion.task_id)!.recurrence
      ? latest.get(completion.task_id) === completion
      : completion.due_on === null,
  }));
}

export function doneDay(done: DoneView): string {
  return toDay(new Date(done.completion.completed_at));
}

export const TILE_MAX = 5;

/** Kachel: fällige Aufgaben (überfällig + heute), die mir oder niemandem zugeteilt sind */
export function tileTasks(open: readonly TaskView[], today: string): { tasks: TaskView[]; more: boolean } {
  const due = open.filter((t) => t.due_on && t.due_on <= today && (t.mine || !t.assignee)).sort(compareTasks);
  return { tasks: due.slice(0, TILE_MAX), more: due.length > TILE_MAX };
}
