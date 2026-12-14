import {
  renameItem,
  resolveMergedItem,
  setItemCategory,
  setItemFavorite,
  type HouseholdContext,
  type RenameResult,
} from '@/shared/catalog/repository';
import { setItemStore } from '@/shared/catalog/manage';
import type { ItemRow } from '@/shared/catalog/tables';
import type { HomebaseDB } from '@/shared/db/database';
import { softDeleteRow, updateRow } from '@/shared/db/repository';
import { updateEntry, type EntryPatch } from './repository';
import type { ShoppingEntryRow } from './tables';

/**
 * Umbenennen und seine Folgen für den Einkauf (Phase 3b).
 *
 * Wird ein Artikel umbenannt, zieht er auf einen neuen Artikel um (shared/catalog renameItem). Einträge, die
 * noch auf den alten zeigen, hängt repairMergedEntries um. Das passiert auf JEDEM Gerät, sobald es den Umzug
 * kennt: direkt nach dem Umbenennen und nach jedem Abgleich (useMergeRepair). So werden auch Einträge
 * richtig, die ein Gerät offline mit dem alten Namen angelegt oder geändert hat.
 *
 * Liegt in derselben Liste schon ein offener Eintrag des neuen Artikels, werden beide zusammengelegt.
 * Gewinner ist immer der älteste (created_at, dann id): Alle Geräte entscheiden gleich, auch wenn sie
 * die Reparatur gleichzeitig ausführen. Vom anderen Eintrag wird übernommen, was dem Gewinner fehlt.
 */

const NOTE_MAX = 200;

function olderFirst(a: ShoppingEntryRow, b: ShoppingEntryRow): number {
  return a.created_at.localeCompare(b.created_at) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

/** Was vom zusammengelegten Eintrag in den Gewinner übergeht (nichts geht verloren, was der Gewinner nicht hat) */
function mergedFields(winner: ShoppingEntryRow, loser: ShoppingEntryRow): Partial<ShoppingEntryRow> {
  const patch: Partial<ShoppingEntryRow> = {};
  if (winner.quantity == null && loser.quantity != null) {
    patch.quantity = loser.quantity;
    patch.unit = loser.unit;
  } else if (
    winner.quantity != null &&
    loser.quantity != null &&
    (winner.unit ?? null) === (loser.unit ?? null) &&
    loser.quantity > winner.quantity
  ) {
    // gleiche Einheit: die größere Menge zählt (zusammenzählen würde doppelt einkaufen)
    patch.quantity = loser.quantity;
  }
  const notes = [winner.note, loser.note].filter((n): n is string => Boolean(n && n.trim()));
  const joined = [...new Set(notes)].join(' · ').slice(0, NOTE_MAX);
  if ((joined || null) !== (winner.note ?? null)) patch.note = joined || null;
  if (!winner.category_id && loser.category_id) patch.category_id = loser.category_id;
  if (!winner.store_id && loser.store_id) patch.store_id = loser.store_id;
  if (!winner.priority_id && loser.priority_id) patch.priority_id = loser.priority_id;
  return patch;
}

/**
 * Kreis auflösen: Benennt Gerät A „X“ in „Y“ um und Gerät B offline (später) „Y“ in „X“, zeigen am Ende
 * beide aufeinander und beide sind gelöscht. Dann wird das Glied mit dem jüngsten Umzug wiederbelebt
 * (bei Gleichstand die größere ID): Alle Geräte entscheiden gleich. merged_at bleibt, so lässt der Server
 * das Wiederbeleben zu (bekannter Umzug, Migration 0005).
 */
function cycleRevivals(items: readonly ItemRow[], byId: ReadonlyMap<string, ItemRow>): ItemRow[] {
  const revive = new Map<string, ItemRow>();
  const done = new Set<string>();
  for (const start of items) {
    if (!start.merged_into || done.has(start.id)) continue;
    const path: ItemRow[] = [];
    const onPath = new Set<string>();
    let current: ItemRow | undefined = start;
    while (current?.merged_into && !onPath.has(current.id) && !done.has(current.id)) {
      onPath.add(current.id);
      path.push(current);
      current = byId.get(current.merged_into);
    }
    if (current && onPath.has(current.id)) {
      const cycle = path.slice(path.indexOf(current));
      const newest = [...cycle].sort(
        (a, b) => (b.merged_at ?? '').localeCompare(a.merged_at ?? '') || (a.id < b.id ? 1 : -1),
      )[0]!;
      revive.set(newest.id, newest);
    }
    for (const row of path) done.add(row.id);
  }
  return [...revive.values()];
}

/** Einträge, die auf einen umgezogenen Artikel zeigen? (schnelle Prüfung für den Hook) */
export function needsMergeRepair(entries: readonly ShoppingEntryRow[], items: readonly ItemRow[]): boolean {
  const merged = new Set(items.filter((i) => i.merged_into).map((i) => i.id));
  return merged.size > 0 && entries.some((e) => !e.deleted_at && merged.has(e.item_id));
}

/**
 * Hängt alle Einträge des Haushalts auf den gültigen Artikel um und legt dabei entstehende Doppel zusammen.
 * Idempotent: ein zweiter Aufruf ändert nichts. Rückgabe: Anzahl geänderter Einträge.
 */
export async function repairMergedEntries(db: HomebaseDB, householdId: string, now = new Date()): Promise<number> {
  const items = (await db.rows('items').where('household_id').equals(householdId).toArray()) as ItemRow[];
  const byId = new Map(items.map((i) => [i.id, i]));
  if (!items.some((i) => i.merged_into)) return 0;

  let changed = 0;
  for (const row of cycleRevivals(items, byId)) {
    const revived = (await updateRow(db, 'items', row.id, { merged_into: null, deleted_at: null }, now)) as ItemRow;
    byId.set(row.id, revived);
    changed++;
  }

  const entries = (
    (await db.rows('shopping_list_entries').where('household_id').equals(householdId).toArray()) as ShoppingEntryRow[]
  ).filter((e) => !e.deleted_at);
  const moved = entries
    .map((e) => ({ entry: e, target: resolveMergedItem(e.item_id, byId) }))
    .filter((m) => m.target !== m.entry.item_id && byId.has(m.target));
  if (!moved.length) return changed;

  const current = new Map(entries.map((e) => [e.id, e]));
  for (const { entry, target } of moved) {
    const updated = (await updateRow(db, 'shopping_list_entries', entry.id, { item_id: target }, now)) as ShoppingEntryRow;
    current.set(entry.id, updated);
    changed++;
  }

  // Doppelte offene Einträge (gleiche Liste, gleicher Artikel) zusammenlegen, nur wo umgehängt wurde
  const touched = new Set(moved.map((m) => `${m.entry.list_id}|${m.target}`));
  const groups = new Map<string, ShoppingEntryRow[]>();
  for (const e of current.values()) {
    if (e.checked_at) continue;
    const key = `${e.list_id}|${e.item_id}`;
    if (!touched.has(key)) continue;
    groups.set(key, [...(groups.get(key) ?? []), e]);
  }
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    const [winner, ...losers] = [...group].sort(olderFirst);
    let best = winner!;
    for (const loser of losers) {
      const patch = mergedFields(best, loser);
      if (Object.keys(patch).length) {
        best = (await updateRow(db, 'shopping_list_entries', best.id, patch, now)) as ShoppingEntryRow;
      }
      await softDeleteRow(db, 'shopping_list_entries', loser.id, now);
      changed++;
    }
  }
  return changed;
}

/** Artikel umbenennen und Einträge gleich mitnehmen (Oberfläche ruft nur das auf) */
export async function renameItemEverywhere(
  db: HomebaseDB,
  ctx: HouseholdContext,
  itemId: string,
  newName: string,
  now = new Date(),
): Promise<RenameResult> {
  const result = await renameItem(db, ctx, itemId, newName, now);
  if (result.status === 'moved') await repairMergedEntries(db, ctx.householdId, now);
  return result;
}

/**
 * „Änderungen speichern“ im Bearbeiten-Blatt. Reihenfolge ist wichtig: erst Menge/Notiz/Kategorie am
 * bearbeiteten Eintrag speichern, DANN umbenennen. Steht der neue Name schon offen auf derselben Liste,
 * legt die Reparatur beide zusammen und übernimmt dabei die gerade gespeicherten Werte, statt die des
 * anderen Eintrags zu überschreiben. Eine ausdrücklich gewählte Kategorie gilt auch für den neuen Artikel.
 * Rückgabe: das Ergebnis des Umbenennens (null = Name unverändert).
 */
export async function saveEntryEdit(
  db: HomebaseDB,
  ctx: HouseholdContext,
  entry: Pick<ShoppingEntryRow, 'id' | 'item_id' | 'list_id'> & { name: string; isFavorite: boolean },
  input: { patch: EntryPatch; favorite: boolean; name: string },
  now = new Date(),
): Promise<RenameResult | null> {
  await updateEntry(db, entry.id, input.patch, now);
  let itemId = entry.item_id;
  let result: RenameResult | null = null;
  const cleaned = input.name.replace(/\s+/g, ' ').trim();
  if (cleaned && cleaned !== entry.name) {
    result = await renameItemEverywhere(db, ctx, entry.item_id, cleaned, now);
    if (result.status === 'moved') {
      itemId = result.item.id;
      const store = input.patch.store_id;
      if (store !== undefined && (result.item.default_store_id ?? null) !== store) await setItemStore(db, itemId, store, now);
      const category = input.patch.category_id;
      if (category !== undefined && result.item.category_id !== category) {
        await setItemCategory(db, itemId, category, now);
        // Eintrag (oder der, mit dem er zusammengelegt wurde) bekommt die gewählte Kategorie
        const entries = (await db.rows('shopping_list_entries').where('list_id').equals(entry.list_id).toArray()) as ShoppingEntryRow[];
        for (const e of entries) {
          if (e.item_id === itemId && !e.deleted_at && e.category_id !== category) {
            await updateRow(db, 'shopping_list_entries', e.id, { category_id: category }, now);
          }
        }
      }
    }
  }
  if (entry.isFavorite !== input.favorite) await setItemFavorite(db, itemId, input.favorite, now);
  return result;
}
