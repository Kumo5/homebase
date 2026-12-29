import type { HouseholdMember } from '@/shared/household/households';
import { addDays } from '@/shared/lib/days';
import { liveCompletions, upcomingDue } from './due';
import type { CompletionRow, DutyRow } from './tables';
import { assignableMembers, compareTasks, dutyFor, type TaskView } from './views';

/** Eine Aufgabe an einem Tag des Kalenders. Nie eine Kopie in der Datenbank, nur gerechnet. */
export type TaskEntry = {
  key: string;
  day: string;
  /** bei einer Vorschau mit deren Termin und der Person, die dann dran wäre */
  task: TaskView;
  /** spätere Wiederholung: Wird erst nach dem Abhaken der vorigen fällig, deshalb noch nicht abhakbar */
  preview: boolean;
  overdue: boolean;
};

/** So weit im Voraus zeigt der Kalender Wiederholungen */
export const PREVIEW_DAYS = 366;

/** Offene Aufgaben mit Termin in [from, to]. Überfälliges steht bei heute, spätere Wiederholungen sind Vorschau. */
export function calendarTasks(
  { open, members, completions, duty = null }: { open: readonly TaskView[]; members: readonly HouseholdMember[]; completions: readonly CompletionRow[]; duty?: DutyRow | null },
  from: string,
  to: string,
  today: string,
): TaskEntry[] {
  const byId = new Map(assignableMembers(members).map((m) => [m.id, m]));
  const active = new Set(byId.keys());
  const live = liveCompletions(completions);
  const horizon = addDays(today, PREVIEW_DAYS);
  const entries: TaskEntry[] = [];
  for (const task of open) {
    if (!task.due_on) continue;
    const overdue = task.due_on < today;
    const day = overdue ? today : task.due_on;
    if (day >= from && day <= to) entries.push({ key: task.id, day, task, preview: false, overdue });
    for (const next of upcomingDue(task, live, active, today, from, to < horizon ? to : horizon)) {
      // Wochendienst: jede Woche eine andere Person
      const person = task.onDuty ? dutyFor({ duty, today }, next.due_on, active) : next.assigned_to;
      const assignee = (person && byId.get(person)) || null;
      entries.push({
        key: `${task.id}:${next.due_on}`,
        day: next.due_on,
        task: { ...task, ...next, assignee, mine: task.visibility === 'private' || Boolean(assignee?.isMe), nextUp: null },
        preview: true,
        overdue: false,
      });
    }
  }
  return entries.sort((a, b) => a.day.localeCompare(b.day) || Number(a.preview) - Number(b.preview) || compareTasks(a.task, b.task));
}
