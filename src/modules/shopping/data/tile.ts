import { effectivePriorityId, priorityLevel, type PriorityInfo } from './priorities';

export type TileList = { id: string; name: string; urgent: boolean };

/**
 * Inhalt der Einkauf-Kachel (Regel in docs/DESIGN.md: das Wichtigste direkt antippbar, keine Statistik):
 * die Listen in der Reihenfolge der App, je Liste nur „hat dringende Einträge ja/nein“.
 * „Dringend“ = offener Eintrag mit einer Priorität über „Normal“ (wie der farbige Rand in der Liste).
 * `lists` kommt schon sortiert und ohne gelöschte Listen (useLists).
 */
export function tileLists(
  lists: readonly { id: string; name: string; deleted_at?: string | null }[],
  entries: readonly { list_id: string; checked_at: string | null; deleted_at: string | null; priority_id?: string | null }[],
  info: PriorityInfo,
): TileList[] {
  const urgentLists = new Set<string>();
  for (const e of entries) {
    if (e.deleted_at || e.checked_at || urgentLists.has(e.list_id)) continue;
    if (priorityLevel(effectivePriorityId(e, info), info) === 'high') urgentLists.add(e.list_id);
  }
  return lists.filter((l) => !l.deleted_at).map((l) => ({ id: l.id, name: l.name, urgent: urgentLists.has(l.id) }));
}

/** Zahl am Symbol: offene Einträge aller Listen; Einträge gelöschter Listen zählen nicht */
export function openEntryCount(
  lists: readonly { id: string; deleted_at?: string | null }[],
  entries: readonly { list_id: string; checked_at: string | null; deleted_at: string | null }[],
): number {
  const active = new Set(lists.filter((l) => !l.deleted_at).map((l) => l.id));
  return entries.filter((e) => !e.deleted_at && !e.checked_at && active.has(e.list_id)).length;
}
