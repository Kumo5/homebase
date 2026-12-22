import type { HomebaseDB } from '@/shared/db/database';
import { createRow, restoreRow, softDeleteRow, updateRow } from '@/shared/db/repository';
import { AppError } from '@/shared/errors/errors';
import type { SyncRow } from '@/shared/sync/types';
import { completionDue, completionId, effectiveDue, liveCompletions, type ActiveMembers, type EffectiveDue, type LiveCompletions } from './due';
import { taskWriteSchema, TASK_TITLE_MAX, type CompletionRow, type TaskRow } from './tables';

/**
 * Datenzugriff der Aufgaben. Alles läuft lokal über das Basis-Repository (Outbox → Sync).
 * Die Oberfläche ruft nur diese Funktionen auf, nie Dexie direkt zum Schreiben.
 */
export type TaskContext = { userId: string; householdId: string };

export type TaskInput = {
  title: string;
  notes: string | null;
  due_on: string | null;
  due_time: string | null;
  recurrence: string | null;
  assigned_to: string | null;
  visibility: 'household' | 'private';
  category_id: string | null;
  /** nur mit Wiederholung; leer = fester Rhythmus */
  repeat_mode: 'after_done' | null;
  /** reihum (mindestens zwei Mitgliedschaften); dran ist assigned_to */
  rotation: string[] | null;
};

export const EMPTY_TASK: TaskInput = {
  title: '',
  notes: null,
  due_on: null,
  due_time: null,
  recurrence: null,
  assigned_to: null,
  visibility: 'household',
  category_id: null,
  repeat_mode: null,
  rotation: null,
};

/**
 * Räumt Eingaben auf und hält dieselben Regeln ein wie die Datenbank: Uhrzeit und Wiederholung nur mit Datum, privat
 * ohne Zuständige, „ab Erledigung“ ohne feste Tage, „reihum“ nur gemeinsam, mit Wiederholung und ab zwei Personen.
 */
export function cleanInput(input: TaskInput): TaskInput {
  const title = [...input.title.replace(/\s+/g, ' ').trim()].slice(0, TASK_TITLE_MAX).join('');
  if (!title) throw new AppError('validation.required');
  const isPrivate = input.visibility === 'private';
  const recurrence = input.due_on ? input.recurrence || null : null;
  const repeatMode = recurrence ? input.repeat_mode || null : null;
  const people = [...new Set(input.rotation ?? [])];
  const rotation = recurrence && !isPrivate && people.length > 1 ? people : null;
  const person = isPrivate ? null : input.assigned_to || null;
  return {
    title,
    notes: input.notes?.trim() || null,
    due_on: input.due_on || null,
    due_time: input.due_on ? input.due_time || null : null,
    recurrence: recurrence && repeatMode ? recurrence.replace(/;(BYDAY|BYMONTHDAY)=[^;]*/g, '') : recurrence,
    // Reihum ist immer jemand aus der Runde dran
    assigned_to: rotation && !(person && rotation.includes(person)) ? rotation[0]! : person,
    visibility: input.visibility,
    category_id: input.category_id || null,
    repeat_mode: repeatMode,
    rotation,
  };
}

function inTransaction<T>(db: HomebaseDB, work: () => Promise<T>): Promise<T> {
  // household_members gehört dazu, weil putRow dort die Gast-Sperre prüft
  return db.transaction(
    'rw',
    [db.rows('tasks'), db.rows('task_completions'), db.rows('household_members'), db._outbox],
    work,
  );
}

async function openTask(db: HomebaseDB, ctx: TaskContext, id: string): Promise<TaskRow> {
  const task = (await db.rows('tasks').get(id)) as TaskRow | undefined;
  if (!task || task.deleted_at || task.household_id !== ctx.householdId) throw new AppError('tasks.error.gone');
  return task;
}

function check(row: Record<string, unknown>) {
  taskWriteSchema.parse(row);
}

export async function createTask(db: HomebaseDB, ctx: TaskContext, input: TaskInput, now = new Date()): Promise<TaskRow> {
  const data = { ...cleanInput(input), moved_to_private: false };
  check({ ...data, deleted_at: null });
  return (await createRow(db, 'tasks', data, ctx, now)) as TaskRow;
}

/** Darf dieses Konto die Aufgabe auf „Nur für mich“ stellen? (Die Datenbank prüft dasselbe.) */
export function canMakePrivate(task: Pick<TaskRow, 'created_by'>, userId: string): boolean {
  return task.created_by === userId;
}

/**
 * Aufgabe ändern. „Gemeinsam → nur für mich“ ist ein Umzug: Die gemeinsame Zeile wird endgültig gelöscht und behält
 * den Inhalt, den die anderen schon kennen; alles Neue steht nur in einer privaten Kopie mit neuer ID.
 * `base`: der Stand beim Öffnen des Formulars. Was dort nicht angefasst wurde, bleibt, wie es jetzt ist. Sonst nähme
 * das Speichern einer Notiz zurück, dass jemand anderes die Aufgabe inzwischen abgehakt hat.
 * `autoDate`: Der Termin kommt aus dem Rhythmus, niemand hat ihn gewählt. Er nimmt deshalb nie ein Häkchen weg.
 */
export function updateTask(
  db: HomebaseDB,
  ctx: TaskContext,
  id: string,
  input: TaskInput,
  now = new Date(),
  base?: TaskInput,
  autoDate = false,
): Promise<TaskRow> {
  return inTransaction(db, async () => {
    const task = await openTask(db, ctx, id);
    const { due_on, assigned_to, done } = await effectiveFor(db, task);
    // Vom Server kommt „18:30:00“, das Formular liefert „18:30“
    const current = {
      ...task,
      due_on,
      assigned_to,
      due_time: task.due_time?.slice(0, 5) ?? null,
      category_id: task.category_id ?? null,
      repeat_mode: task.repeat_mode ?? null,
      rotation: task.rotation ?? null,
    };
    const merged = base ? keepUntouched(current, cleanInput(base), cleanInput(input)) : input;
    // Jemand außerhalb der Runde gewählt (sie ist nicht zu sehen, wenn nur noch eine Person davon dabei ist): Runde endet
    if (base && merged.rotation && !same(merged.assigned_to, current.assigned_to) && !merged.rotation.includes(merged.assigned_to ?? '')) {
      merged.rotation = null;
    }
    const data = cleanInput(merged);
    if (autoDate && data.recurrence) {
      const free = effectiveDue({ ...data, id }, await liveFor(db, id), await activeMembers(db, task.household_id));
      if (!free.done) data.due_on = free.due_on;
    }
    if (task.visibility === 'household' && data.visibility === 'private') return moveToPrivate(db, ctx, task, data, now);
    if (!(Object.keys(data) as (keyof TaskInput)[]).some((key) => !same(data[key], current[key]))) return task;
    check({ ...task, ...data });
    const updated = (await updateRow(db, 'tasks', id, data, now)) as TaskRow;
    // Von Hand auf einen schon abgehakten Termin gestellt (oder wieder einmalig): Dann soll sie wieder offen sein.
    // Wurde nur etwas anderes geändert, bleibt das Häkchen; der wirksame Termin springt weiter (due.ts).
    if (!done && ((data.due_on !== due_on && !autoDate) || !data.recurrence)) {
      const old = (await liveFor(db, id)).get(completionId(id, completionDue(updated)));
      if (old) await softDeleteRow(db, 'task_completions', old.id, now);
    }
    return updated;
  });
}

function same(a: TaskInput[keyof TaskInput], b: TaskInput[keyof TaskInput]): boolean {
  return Array.isArray(a) && Array.isArray(b) ? a.join() === b.join() : a === b;
}

function keepUntouched(current: TaskInput, base: TaskInput, input: TaskInput): TaskInput {
  const result = { ...input };
  const keep = <K extends keyof TaskInput>(key: K) => {
    if (same(input[key], base[key])) result[key] = current[key];
  };
  (Object.keys(input) as (keyof TaskInput)[]).forEach(keep);
  return result;
}

async function moveToPrivate(db: HomebaseDB, ctx: TaskContext, task: TaskRow, data: TaskInput, now: Date): Promise<TaskRow> {
  if (!canMakePrivate(task, ctx.userId)) throw new AppError('tasks.error.notCreator');
  const live = await liveFor(db, task.id);
  const { due_on, done: isDone } = await effectiveFor(db, task);
  const done = isDone ? live.get(completionId(task.id, completionDue({ ...task, due_on }))) : undefined;
  await updateRow(db, 'tasks', task.id, { deleted_at: now.toISOString(), moved_to_private: true }, now);
  const copy = await createTask(db, ctx, data, now);
  // War sie schon erledigt, soll die Kopie nicht wieder offen sein
  if (done) await putCompletion(db, ctx, copy, done.completed_by, done.completed_at, now);
  return copy;
}

export function deleteTask(db: HomebaseDB, ctx: TaskContext, id: string, now = new Date()) {
  return inTransaction(db, async () => {
    await openTask(db, ctx, id);
    return softDeleteRow(db, 'tasks', id, now);
  });
}

/** „Rückgängig“ nach dem Löschen. Eine privat gestellte Aufgabe kommt nie zurück. */
export function restoreTask(db: HomebaseDB, id: string, now = new Date()) {
  return inTransaction(db, async () => {
    const task = (await db.rows('tasks').get(id)) as TaskRow | undefined;
    if (!task || task.moved_to_private) return undefined;
    return restoreRow(db, 'tasks', id, now);
  });
}

async function liveFor(db: HomebaseDB, taskId: string): Promise<LiveCompletions> {
  return liveCompletions((await db.rows('task_completions').where('task_id').equals(taskId).toArray()) as CompletionRow[]);
}

/** Aktive Mitgliedschaften ohne Gäste: Nur sie können an der Reihe sein */
async function activeMembers(db: HomebaseDB, householdId: string): Promise<ActiveMembers> {
  const rows = await db.rows('household_members').where('household_id').equals(householdId).toArray();
  return new Set(rows.filter((m) => !m.deleted_at && m.role !== 'guest').map((m) => m.id));
}

async function effectiveFor(db: HomebaseDB, task: TaskRow): Promise<EffectiveDue> {
  return effectiveDue(task, await liveFor(db, task.id), await activeMembers(db, task.household_id));
}

async function putCompletion(
  db: HomebaseDB,
  ctx: TaskContext,
  task: TaskRow,
  completedBy: string,
  completedAt: string,
  now: Date,
): Promise<SyncRow> {
  const dueOn = completionDue(task);
  const id = completionId(task.id, dueOn);
  // Wer dran war, zählt nur reihum: fürs Weiterreichen, fürs Zurücknehmen und im Verlauf
  const values = { completed_at: completedAt, completed_by: completedBy, assigned_to: task.rotation ? task.assigned_to : null };
  if (await db.rows('task_completions').get(id)) {
    return (await updateRow(db, 'task_completions', id, { ...values, deleted_at: null }, now))!;
  }
  return createRow(db, 'task_completions', { id, task_id: task.id, due_on: dueOn, ...values }, ctx, now);
}

/** Eigene (aktive) Mitgliedschaft im Haushalt */
async function myMembership(db: HomebaseDB, ctx: TaskContext): Promise<string> {
  const rows = await db.rows('household_members').where('household_id').equals(ctx.householdId).toArray();
  const mine = rows.find((m) => m.user_id === ctx.userId && !m.deleted_at);
  if (!mine) throw new AppError('guest.readOnly');
  return mine.id;
}

/**
 * Abhaken. `shownDue` ist die Fälligkeit, die auf dem Bildschirm stand: Ein doppelter Tipp (oder ein Abgleich
 * dazwischen) hakt so nie gleich den nächsten Termin mit ab. Wiederkehrende Aufgaben rücken auf den nächsten Termin
 * (fester Rhythmus oder ab heute), reihum mit der nächsten Person; ist die Wiederholung zu Ende, bleiben sie erledigt.
 */
export function completeTask(
  db: HomebaseDB,
  ctx: TaskContext,
  id: string,
  shownDue: string | null,
  now = new Date(),
): Promise<boolean> {
  return inTransaction(db, async () => {
    const task = await openTask(db, ctx, id);
    const { due_on, assigned_to, done } = await effectiveFor(db, task);
    if (done || due_on !== shownDue) return false;
    const current = { ...task, due_on, assigned_to };
    await putCompletion(db, ctx, current, await myMembership(db, ctx), now.toISOString(), now);
    const next = await effectiveFor(db, current);
    if (next.due_on !== task.due_on || next.assigned_to !== task.assigned_to) {
      await updateRow(db, 'tasks', id, { due_on: next.due_on, assigned_to: next.assigned_to }, now);
    }
    return true;
  });
}

/**
 * Häkchen wegnehmen: Die Aufgabe ist wieder offen, eine wiederkehrende steht wieder auf dem abgehakten Termin
 * (reihum mit der Person, die da dran war).
 */
export function reopenTask(db: HomebaseDB, ctx: TaskContext, completion: string, now = new Date()): Promise<void> {
  return inTransaction(db, async () => {
    const row = (await db.rows('task_completions').get(completion)) as CompletionRow | undefined;
    if (!row || row.deleted_at) return;
    const task = await openTask(db, ctx, row.task_id);
    const current = await effectiveFor(db, task);
    await softDeleteRow(db, 'task_completions', row.id, now);
    // Nur zurück, nie vor: Ist schon ein früherer Termin offen, bleibt er stehen
    if (!row.due_on || !task.recurrence || !current.due_on || row.due_on >= current.due_on) return;
    const person = (task.rotation && row.assigned_to) || current.assigned_to;
    if (task.due_on !== row.due_on || task.assigned_to !== person) {
      await updateRow(db, 'tasks', task.id, { due_on: row.due_on, assigned_to: person }, now);
    }
  });
}
