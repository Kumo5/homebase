import type { SyncRow } from '@/shared/sync/types';

/**
 * Nachbau des Server-Triggers items_zusammenfuehren (supabase/migrations/0005_einkauf_reihenfolge.sql)
 * für den Test-Server (FakeServer). Die App selbst braucht ihn nicht; ändert sich der Trigger, hier mitziehen.
 */
export function serverItemsMergeGuard(old: SyncRow, incoming: SyncRow): SyncRow {
  const row = { ...incoming };
  const sameTime = (a: unknown, b: unknown) =>
    a == null || b == null ? a == b : Date.parse(String(a)) === Date.parse(String(b));
  if (old.merged_into != null && !sameTime(row.merged_at, old.merged_at)) {
    row.merged_into = old.merged_into;
    row.merged_at = old.merged_at;
    row.deleted_at = old.deleted_at;
  }
  if (row.merged_into != null && row.deleted_at == null) {
    row.deleted_at = old.deleted_at ?? row.updated_at;
  }
  return row;
}
