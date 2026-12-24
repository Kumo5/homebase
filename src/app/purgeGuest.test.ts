import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { syncTables } from './modules';
import { HomebaseDB } from '@/shared/db/database';
import { lastImport, RECEIPT } from '@/shared/import/apply';
import type { SyncRow } from '@/shared/sync/types';
import { purgeGuestData } from '@/shared/household/purge';

const [ME, A, B] = ['u1', 'haushalt-a', 'haushalt-b'];

describe('Gäste behalten keine Finanzen auf dem Gerät', () => {
  it('löscht Zeilen, Wartendes und Stand nur dort, wo man Gast ist, und nichts anderes', async () => {
    const db = new HomebaseDB('gast', syncTables);
    const put = (table: string, row: Record<string, unknown>) => db.rows(table).put(row as unknown as SyncRow);
    await put('household_members', { id: 'm1', household_id: A, user_id: ME, role: 'guest', deleted_at: null });
    await put('household_members', { id: 'm2', household_id: B, user_id: ME, role: 'member', deleted_at: null });
    for (const [id, hid] of [['a', A], ['b', B]] as const) {
      await put('finance_entries', { id, household_id: hid });
      await put('notes', { id, household_id: hid });
      for (const table of ['finance_entries', 'notes']) {
        await db._outbox.put({ table, row_id: id, updated_at: '2026-01-01', attempts: 0, next_attempt_at: 0 });
        await db._sync_state.put({ table: `${table}@${hid}` } as never);
      }
    }
    for (const hid of [A, B]) {
      for (const table of ['finance_entries', 'notes']) {
        await db._conflicts.add({ table, row_id: 'x', detected: 'upload', lost: { household_id: hid } as unknown as SyncRow, winner_updated_at: null, at: '2026-01-01' });
      }
    }
    await db._meta.put({ key: RECEIPT, value: { at: '', householdId: A, count: 2, rows: [{ table: 'finance_entries', id: 'a' }, { table: 'notes', id: 'a' }] } });
    await purgeGuestData(db, syncTables, ME);
    expect((await db.rows('finance_entries').toArray()).map((r) => r.id)).toEqual(['b']);
    expect((await db.rows('notes').toArray()).map((r) => r.id)).toEqual(['a', 'b']);
    expect((await db._outbox.toArray()).map((e) => `${e.table}:${e.row_id}`).sort()).toEqual(['finance_entries:b', 'notes:a', 'notes:b']);
    expect((await db._sync_state.toArray()).map((s) => s.table).sort()).toEqual([`finance_entries@${B}`, `notes@${A}`, `notes@${B}`]);
    expect((await db._conflicts.toArray()).map((c) => `${c.table}@${c.lost.household_id}`).sort()).toEqual([`finance_entries@${B}`, `notes@${A}`, `notes@${B}`]);
    expect((await lastImport(db))?.rows.map((r) => r.table)).toEqual(['notes']);
    await db.delete();
  });
});
