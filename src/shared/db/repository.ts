import { AppError } from '@/shared/errors/errors';
import type { HomebaseDB } from './database';
import type { SyncRow } from '@/shared/sync/types';
import { compareTs } from '@/shared/sync/time';

/**
 * Basis-Repository: Alle Module schreiben über diese Funktionen. Jeder Schreibvorgang ist EINE
 * Transaktion über Datentabelle + Outbox (docs/SYNC.md, Abschnitt 2). Pro Zeile gibt es höchstens
 * einen Outbox-Eintrag mit der neuesten Fassung.
 */

type Listener = () => void;
const listeners = new Set<Listener>();

/** Die Sync-Steuerung hört hier mit und synchronisiert kurz nach einer lokalen Änderung. */
export function onLocalChange(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function notify() {
  for (const l of listeners) l();
}

/** Für Änderungen außerhalb der Datentabellen (z. B. ein neues Bild): Sync bald starten */
export function notifyLocalChange(): void {
  notify();
}

/**
 * Zeitstempel für eine Änderung: jetzt, aber mindestens 1 ms nach der bisherigen Fassung.
 * So gewinnt eine bewusste Änderung auch dann, wenn die vorige Fassung von einem Gerät mit
 * leicht vorgehender Uhr stammt.
 */
export function nextUpdatedAt(previous: string | undefined, now: Date = new Date()): string {
  const prevMs = previous ? Math.ceil(Date.parse(previous)) : NaN;
  if (!previous || !Number.isFinite(prevMs)) return now.toISOString();
  return compareTs(now.toISOString(), previous) > 0 ? now.toISOString() : new Date(prevMs + 1).toISOString();
}

/** Fundament-Tabellen: eigene Regeln (persönlicher Haushalt beim Erststart), nicht von der Gast-Sperre betroffen */
const FOUNDATION = new Set(['households', 'household_members', 'profiles']);

/**
 * Gast-Sperre (Phase 7b): Gäste dürfen in einem Haushalt nur lesen. Der Server lehnt ihre Änderungen ohnehin ab;
 * hier fällt es sofort auf, statt dass Änderungen im Gerät hängen bleiben. Die Meldung zeigt jede Fehleranzeige.
 */
export async function isGuestIn(db: HomebaseDB, householdId: string): Promise<boolean> {
  if (!db.userId) return false;
  const memberships = await db.rows('household_members').where('household_id').equals(householdId).toArray();
  return memberships.some((m) => m.user_id === db.userId && !m.deleted_at && m.role === 'guest');
}

/** Speichert eine Zeile genau so (updated_at muss gesetzt sein) und merkt sie zum Hochladen vor. */
export async function putRow(db: HomebaseDB, table: string, row: SyncRow): Promise<SyncRow> {
  if (!FOUNDATION.has(table) && typeof row.household_id === 'string' && (await isGuestIn(db, row.household_id))) {
    throw new AppError('guest.readOnly');
  }
  await db.transaction('rw', db.rows(table), db._outbox, async () => {
    await db.rows(table).put(row);
    await db._outbox.put({ table, row_id: row.id, updated_at: row.updated_at, attempts: 0, next_attempt_at: 0 });
  });
  notify();
  return row;
}

/**
 * Viele Zeilen auf einmal (Import), innerhalb der laufenden Transaktion des Aufrufers. `added` wird nur angelegt: Gibt es
 * eine ID schon, scheitert alles und nichts ist gespeichert. `changed` ersetzt Zeilen, deren Fassung der Aufrufer kennt.
 */
export async function addRows(
  db: HomebaseDB,
  householdId: string,
  added: readonly { table: string; rows: SyncRow[] }[],
  changed: readonly { table: string; before: SyncRow; row: SyncRow }[] = [],
): Promise<void> {
  if (await isGuestIn(db, householdId)) throw new AppError('guest.readOnly');
  // Inzwischen nicht mehr dabei: Der Server nähme nichts mehr an, und die Warteschlange bliebe für immer stehen
  const members = await db.rows('household_members').where('household_id').equals(householdId).toArray();
  if (!members.some((m) => m.user_id === db.userId && !m.deleted_at)) throw new AppError('import.error.access');
  const pending = (table: string, row: SyncRow) => ({ table, row_id: row.id, updated_at: row.updated_at, attempts: 0, next_attempt_at: 0 });
  for (const { table, rows } of added) {
    if (rows.some((r) => r.household_id !== householdId)) throw new AppError('error.unknown');
    await db.rows(table).bulkAdd(rows);
    await db._outbox.bulkPut(rows.map((r) => pending(table, r)));
  }
  for (const { table, before, row } of changed) {
    const current = await db.rows(table).get(row.id);
    if (!current || current.household_id !== householdId || current.updated_at !== before.updated_at) throw new AppError('error.unknown');
    await db.rows(table).put(row);
    await db._outbox.put(pending(table, row));
  }
  notify();
}

export type WriteContext = { userId: string; householdId?: string };

/** Neue Zeile anlegen: ID entsteht im Browser, created_* und household_id werden gesetzt. */
export async function createRow(
  db: HomebaseDB,
  table: string,
  data: Record<string, unknown>,
  ctx: WriteContext,
  now: Date = new Date(),
): Promise<SyncRow> {
  const ts = now.toISOString();
  const row: SyncRow = {
    ...data,
    id: typeof data.id === 'string' ? data.id : crypto.randomUUID(),
    ...(ctx.householdId ? { household_id: ctx.householdId } : {}),
    created_by: ctx.userId,
    created_at: ts,
    updated_at: ts,
    deleted_at: null,
  };
  return putRow(db, table, row);
}

/** Zeile ändern. Unveränderliche Spalten (id, household_id, created_*) bleiben unangetastet. */
export async function updateRow(
  db: HomebaseDB,
  table: string,
  id: string,
  patch: Record<string, unknown>,
  now: Date = new Date(),
): Promise<SyncRow | undefined> {
  const existing = await db.rows(table).get(id);
  if (!existing) return undefined;
  const { id: _i, household_id: _h, created_by: _c, created_at: _a, server_updated_at: _s, ...allowed } = patch;
  const row: SyncRow = { ...existing, ...allowed, updated_at: nextUpdatedAt(existing.updated_at, now) };
  return putRow(db, table, row);
}

/** Löschen = deleted_at setzen (Soft Delete). Die Oberfläche blendet solche Zeilen aus. */
export function softDeleteRow(db: HomebaseDB, table: string, id: string, now: Date = new Date()) {
  return updateRow(db, table, id, { deleted_at: now.toISOString() }, now);
}

/** „Rückgängig“ nach dem Löschen */
export function restoreRow(db: HomebaseDB, table: string, id: string, now: Date = new Date()) {
  return updateRow(db, table, id, { deleted_at: null }, now);
}
