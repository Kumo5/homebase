import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { HomebaseDB } from '@/shared/db/database';
import { foundationTables } from '@/shared/household/tables';
import type { SyncRow } from '@/shared/sync/types';
import { canMakePrivate, createEntry, deleteEntry, restoreEntry, toInput, updateEntry, type FinanceInput } from './repository';
import { financeSchema, financeTables, type FinanceRow } from './tables';

const [ME, KIM, HOME] = ['00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000010'];
const ctx = { userId: ME, householdId: HOME };
const kim = { userId: KIM, householdId: HOME };
const dbs: HomebaseDB[] = [];
afterEach(async () => {
  for (const db of dbs.splice(0)) await db.delete();
});

async function openDb(role = 'owner') {
  const db = new HomebaseDB(`finance-${crypto.randomUUID()}`, [...foundationTables, ...financeTables]);
  db.userId = ME;
  dbs.push(db);
  await db.rows('household_members').put({ id: '00000000-0000-4000-8000-000000000011', household_id: HOME, user_id: ME, role, deleted_at: null } as unknown as SyncRow);
  return db;
}
const input = (more: Partial<FinanceInput> = {}): FinanceInput => ({
  kind: 'expense', title: ' Strom ', category: ' Energie ', steps: [{ from: '2026-12-01', cents: 100, every: 1 }],
  once_on: null, ends_on: null, cancel_by: null, notes: null, visibility: 'private', ...more,
});
const rows = async (db: HomebaseDB) => (await db.rows('finance_entries').toArray()) as FinanceRow[];

describe('Einträge speichern', () => {
  it('räumt Texte auf und passt zum Schema', async () => {
    const db = await openDb();
    const row = await createEntry(db, ctx, input());
    expect(row).toMatchObject({ title: 'Strom', category: 'Energie', visibility: 'private', once_on: null });
    expect(financeSchema.safeParse({ ...row, server_updated_at: row.updated_at }).success).toBe(true);
    expect(await db._outbox.count()).toBe(1);
  });

  it('Budgets und Einmaliges: gespeichert wie eingetragen, bleiben es auch beim Privatstellen', async () => {
    const db = await openDb();
    await expect(createEntry(db, ctx, input({ kind: 'budget', category: ' ' }))).rejects.toThrow();
    const budget = await createEntry(db, ctx, input({ kind: 'budget', title: 'Essen', category: 'Essen', once_on: '2026-12-09' }));
    expect(budget).toMatchObject({ kind: 'budget', once_on: null });
    const row = await createEntry(db, ctx, input({ once_on: '2026-12-09', ends_on: '2027-01-01', cancel_by: '2027-01-01', visibility: 'household' }));
    expect(row).toMatchObject({ once_on: '2026-12-09', ends_on: null, cancel_by: null });
    const base = toInput(row);
    const moved = await updateEntry(db, ctx, row.id, { ...base, visibility: 'private' }, base);
    expect(moved).toMatchObject({ kind: 'expense', once_on: '2026-12-09', visibility: 'private' });
    expect((await updateEntry(db, ctx, moved.id, { ...toInput(moved), once_on: '2026-12-10' }, toInput(moved))).once_on).toBe('2026-12-10');
  });

  it('lehnt eine IBAN und kaputte Stufen ab und speichert dann nichts', async () => {
    const db = await openDb();
    await expect(createEntry(db, ctx, input({ notes: 'DE89 3704 0044 0532 0130 00' }))).rejects.toThrow();
    await expect(createEntry(db, ctx, input({ steps: [{ from: '2026-12-02', cents: 1, every: 1 }] }))).rejects.toThrow();
    expect(await rows(db)).toEqual([]);
  });

  it('Gäste können nichts schreiben', async () => {
    const db = await openDb('guest');
    await expect(createEntry(db, ctx, input())).rejects.toThrow();
    expect(await rows(db)).toEqual([]);
  });

  it('ohne Änderung wird nichts gespeichert; Unberührtes behält den neueren Stand', async () => {
    const db = await openDb();
    const row = await createEntry(db, ctx, input({ visibility: 'household' }));
    await db._outbox.clear();
    const base = toInput(row);
    await updateEntry(db, ctx, row.id, base, base);
    expect(await db._outbox.count()).toBe(0);
    // inzwischen hat jemand die Notiz geändert
    await db.rows('finance_entries').update(row.id, { notes: 'neu' });
    await updateEntry(db, ctx, row.id, { ...base, title: 'Strom neu' }, base);
    expect((await rows(db))[0]).toMatchObject({ title: 'Strom neu', notes: 'neu' });
  });

  it('privat stellen: gemeinsame Zeile weg, neue private mit neuer ID, kein Rückgängig', async () => {
    const db = await openDb();
    const row = await createEntry(db, ctx, input({ visibility: 'household' }));
    const base = toInput(row);
    const moved = await updateEntry(db, ctx, row.id, { ...base, title: 'Geheim', visibility: 'private' }, base);
    expect(moved.id).not.toBe(row.id);
    const old = (await rows(db)).find((r) => r.id === row.id)!;
    expect(old).toMatchObject({ title: 'Strom', moved_to_private: true, visibility: 'household' });
    expect(old.deleted_at).toBeTruthy();
    expect(await restoreEntry(db, row.id)).toBeUndefined();
  });

  it('nur wer es angelegt hat, darf es privat stellen', async () => {
    const db = await openDb();
    const row = await createEntry(db, kim, input({ visibility: 'household' }));
    const base = toInput(row);
    expect(canMakePrivate(row, ME)).toBe(false);
    await expect(updateEntry(db, ctx, row.id, { ...base, visibility: 'private' }, base)).rejects.toThrow();
  });

  it('inzwischen freigegeben: nichts Privates landet bei allen', async () => {
    const db = await openDb();
    const row = await createEntry(db, ctx, input());
    const base = toInput(row);
    await db.rows('finance_entries').update(row.id, { visibility: 'household' });
    await expect(updateEntry(db, ctx, row.id, { ...base, notes: 'privat' }, base)).rejects.toThrow();
  });

  it('Beträge inzwischen anders: nicht überschreiben; andere Feld-Reihenfolge vom Server stört nicht', async () => {
    const db = await openDb();
    const row = await createEntry(db, ctx, input({ visibility: 'household' }));
    const base = toInput(row);
    const mine = { ...base, steps: [{ ...base.steps[0]!, due: '2026-12-05' }] };
    await db.rows('finance_entries').update(row.id, { steps: [{ every: 1, cents: 999, from: '2026-12-01' }] });
    await expect(updateEntry(db, ctx, row.id, mine, base)).rejects.toThrow('finance.error.changed');
    // dieselbe Änderung auf zwei Geräten ist keine Kollision
    await db.rows('finance_entries').update(row.id, { steps: [{ due: '2026-12-05', every: 1, cents: 100, from: '2026-12-01' }] });
    await updateEntry(db, ctx, row.id, mine, base);
    await db.rows('finance_entries').update(row.id, { steps: [{ every: 1, cents: 100, from: '2026-12-01' }] });
    await updateEntry(db, ctx, row.id, mine, base);
    expect((await rows(db))[0]!.steps[0]!.due).toBe('2026-12-05');
  });

  it('löschen und zurückholen', async () => {
    const db = await openDb();
    const row = await createEntry(db, ctx, input());
    await deleteEntry(db, ctx, row.id);
    expect((await rows(db))[0]!.deleted_at).toBeTruthy();
    await restoreEntry(db, row.id);
    expect((await rows(db))[0]!.deleted_at).toBeNull();
  });
});
