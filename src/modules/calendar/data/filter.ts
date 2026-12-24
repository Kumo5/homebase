import type { TaskEntry } from '@/modules/tasks/api';
import type { HouseholdMember } from '@/shared/household/households';
import type { EventRow } from './tables';

/** Gewählte Person (Mitgliedschaft) */
export type PersonFilter = Pick<HouseholdMember, 'id' | 'isMe'>;

/**
 * Gehört der Termin zu dieser Person? Ohne eingetragene Person bleibt er sichtbar, weil er alle betreffen kann; wer nicht
 * mehr dabei ist, zählt nicht. „Nur für mich“ gehört immer zu mir.
 */
export function eventMatches(item: { participants: readonly string[]; event: Pick<EventRow, 'visibility'> }, person: PersonFilter, active: ReadonlySet<string>): boolean {
  if (item.event.visibility === 'private') return person.isMe;
  const present = item.participants.filter((id) => active.has(id));
  return !present.length || present.includes(person.id);
}

/** Dasselbe für Aufgaben: Ohne Zuständige bleiben sie sichtbar */
export function taskMatches({ task }: Pick<TaskEntry, 'task'>, person: PersonFilter): boolean {
  if (task.visibility === 'private') return person.isMe;
  return !task.assignee || task.assignee.id === person.id;
}

const TASKS_KEY = 'homebase.calendar.tasks';

/** Aufgaben im Kalender zeigen? Je Gerät gemerkt, anfangs an */
export function showsTasks(): boolean {
  try {
    return localStorage.getItem(TASKS_KEY) !== '0';
  } catch {
    return true;
  }
}

export function rememberTasks(show: boolean): void {
  try {
    localStorage.setItem(TASKS_KEY, show ? '1' : '0');
  } catch {
    // privater Modus: gilt dann nur, solange die Seite offen ist
  }
}
