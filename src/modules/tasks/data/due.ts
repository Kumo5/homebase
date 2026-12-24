import { v5 } from 'uuid';
import { HOMEBASE_ID_NAMESPACE } from '@/shared/household/ids';
import { addDays, localToday, MAX_DAY } from '@/shared/lib/days';
import { nextOccurrence, parseRecurrence, type Recurrence } from '@/shared/recurrence/recurrence';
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

/** Wer kann zuständig sein? IDs der aktiven Mitgliedschaften ohne Gäste */
export type ActiveMembers = ReadonlySet<string>;

/**
 * Reihum: die nächste Person nach `current`, Gäste und Ausgetretene werden übersprungen.
 * `current` unbekannt oder nicht (mehr) in der Runde: die erste aktive. Niemand mehr aktiv: null.
 */
export function nextInRotation(rotation: readonly string[], current: string | null, active: ActiveMembers): string | null {
  const start = current ? rotation.indexOf(current) : -1;
  for (let i = 1; i <= rotation.length; i++) {
    const candidate = rotation[(start + i) % rotation.length]!;
    if (active.has(candidate)) return candidate;
  }
  return null;
}

function personOnDuty(rotation: readonly string[], person: string | null, active: ActiveMembers): string | null {
  return person && rotation.includes(person) && active.has(person) ? person : nextInRotation(rotation, person, active);
}

/** Termin nach dem Abhaken von `due` am Tag `doneOn`; null = Die Wiederholung ist zu Ende. */
function dueAfter(rule: Recurrence, afterDone: boolean, due: string, doneOn: string): string | null {
  // Fester Rhythmus, aber nach dem Tag des Abhakens: Überfälliges holt man nicht Termin für Termin nach
  if (!afterDone) return nextOccurrence(rule, due, doneOn);
  // Ab Erledigung: Abstand zählt ab dem Tag des Abhakens. Immer nach dem abgehakten Termin, auch wenn man früh dran war
  const next = nextOccurrence({ ...rule, byDay: [], byMonthDay: null }, doneOn, doneOn);
  if (!next || next > due) return next;
  const dayAfter = addDays(due, 1);
  return dayAfter > MAX_DAY || (rule.until && dayAfter > rule.until) ? null : dayAfter;
}

/**
 * Spätere Termine einer wiederkehrenden Aufgabe in [from, to], angenommen, jeder wird an seinem Tag abgehakt (Überfälliges
 * heute). Schon früher Abgehaktes fehlt, wie in effectiveDue. `task` trägt den wirksamen Termin (effectiveDue), der selbst nicht dabei ist.
 */
export function upcomingDue(
  task: Pick<TaskRow, 'id' | 'due_on' | 'recurrence' | 'repeat_mode' | 'rotation' | 'assigned_to'>,
  live: LiveCompletions,
  active: ActiveMembers,
  today: string,
  from: string,
  to: string,
): { due_on: string; assigned_to: string | null }[] {
  const rule = parseRecurrence(task.recurrence);
  if (!rule || !task.due_on) return [];
  const afterDone = task.repeat_mode === 'after_done';
  const rotation = task.rotation ?? null;
  const result: { due_on: string; assigned_to: string | null }[] = [];
  let due = task.due_on;
  let person = task.assigned_to;
  let doneOn = due < today ? today : due;
  // Fester Rhythmus ohne Reihum hängt nicht vom Vorigen ab: gleich an den Anfang springen
  const start = addDays(from, -1);
  if (!afterDone && !rotation && start > doneOn) doneOn = start;
  for (let i = 0; i < MAX_STEPS; i++) {
    const next = dueAfter(rule, afterDone, due, doneOn);
    if (!next || next > to) break;
    if (rotation) person = nextInRotation(rotation, person, active);
    const completion = live.get(completionId(task.id, next));
    if (completion) person = rotation ? (completion.assigned_to ?? person) : person;
    else if (next >= from) result.push({ due_on: next, assigned_to: person });
    // Fester Rhythmus rechnet immer vom echten Termin aus, sonst rutschte z. B. der 31. auf den 28.
    if (afterDone) due = next;
    const completedOn = completion ? localToday(new Date(completion.completed_at)) : next;
    doneOn = afterDone || completedOn > next ? completedOn : next;
  }
  return result;
}

const MAX_STEPS = 5000;

export type EffectiveDue = {
  due_on: string | null;
  /** zuständig für genau diesen Termin */
  assigned_to: string | null;
  /** erledigt: einmalig abgehakt oder die Wiederholung ist zu Ende */
  done: boolean;
};

/**
 * Wirksamer Termin UND wer dann dran ist (gehört immer zusammen). Meist steht beides einfach in der Zeile. Hat aber
 * ein Gerät mit altem Stand die Aufgabe bearbeitet, steht dort wieder ein schon abgehakter Termin: Dann gilt der
 * nächste, sonst verschwände die Aufgabe aus allen Listen, und reihum wäre dieselbe Person zweimal dran.
 */
export function effectiveDue(
  task: Pick<TaskRow, 'id' | 'due_on' | 'recurrence' | 'repeat_mode' | 'rotation' | 'assigned_to'>,
  live: LiveCompletions,
  active: ActiveMembers,
): EffectiveDue {
  const rule = parseRecurrence(task.recurrence);
  if (!rule || !task.due_on) {
    return { due_on: task.due_on, assigned_to: task.assigned_to, done: live.has(completionId(task.id, null)) };
  }
  const rotation = task.rotation ?? null;
  let due = task.due_on;
  let person = rotation ? personOnDuty(rotation, task.assigned_to, active) : task.assigned_to;
  for (let i = 0; i < MAX_STEPS; i++) {
    const completion = live.get(completionId(task.id, due));
    if (!completion) return { due_on: due, assigned_to: person, done: false };
    const next = dueAfter(rule, task.repeat_mode === 'after_done', due, localToday(new Date(completion.completed_at)));
    if (!next) return { due_on: due, assigned_to: person, done: true };
    // Einspringen zählt für die eingeteilte Person: weiter geht es nach ihr, nicht nach der, die abgehakt hat
    if (rotation) person = nextInRotation(rotation, completion.assigned_to ?? person, active);
    due = next;
  }
  return { due_on: due, assigned_to: person, done: false };
}
