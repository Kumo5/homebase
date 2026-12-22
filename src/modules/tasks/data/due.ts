import { v5 } from 'uuid';
import { HOMEBASE_ID_NAMESPACE } from '@/shared/household/ids';
import { localToday } from '@/shared/lib/days';
import { nextOccurrence, parseRecurrence } from '@/shared/recurrence/recurrence';
import type { CompletionRow, TaskRow } from './tables';

/** Feste ID: Haken zwei Geräte offline dieselbe Fälligkeit ab, entsteht trotzdem nur ein Eintrag. */
export function completionId(taskId: string, dueOn: string | null): string {
  return v5(`${taskId.toLowerCase()}:done:${dueOn ?? 'once'}`, HOMEBASE_ID_NAMESPACE);
}

/** Unter welcher Fälligkeit wird abgehakt? Einmalige Aufgaben haben genau einen Erledigt-Eintrag. */
export function completionDue(task: Pick<TaskRow, 'due_on' | 'recurrence'>): string | null {
  return task.recurrence ? task.due_on : null;
}

/** Gültige Erledigt-Einträge nach ID */
export type LiveCompletions = ReadonlyMap<string, CompletionRow>;

export function liveCompletions(rows: readonly CompletionRow[]): LiveCompletions {
  return new Map(rows.filter((c) => !c.deleted_at).map((c) => [c.id, c]));
}

const MAX_STEPS = 5000;

/**
 * Wirksamer Termin. Meist steht er einfach in der Zeile. Hat aber ein Gerät mit altem Stand die Aufgabe bearbeitet,
 * steht dort wieder ein schon abgehakter Termin: Dann gilt der nächste, sonst verschwände die Aufgabe aus allen Listen.
 * `done` = erledigt (einmalig abgehakt oder die Wiederholung ist zu Ende).
 */
export function effectiveDue(
  task: Pick<TaskRow, 'id' | 'due_on' | 'recurrence'>,
  live: LiveCompletions,
): { due_on: string | null; done: boolean } {
  const rule = parseRecurrence(task.recurrence);
  if (!rule || !task.due_on) return { due_on: task.due_on, done: live.has(completionId(task.id, null)) };
  let due = task.due_on;
  for (let i = 0; i < MAX_STEPS; i++) {
    const completion = live.get(completionId(task.id, due));
    if (!completion) return { due_on: due, done: false };
    // Fester Rhythmus, aber nach dem Tag des Abhakens: Überfälliges holt man nicht Termin für Termin nach
    const next = nextOccurrence(rule, due, localToday(new Date(completion.completed_at)));
    if (!next) return { due_on: due, done: true };
    due = next;
  }
  return { due_on: due, done: false };
}
