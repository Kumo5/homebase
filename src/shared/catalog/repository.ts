import type { HomebaseDB } from '@/shared/db/database';
import { createRow, putRow, updateRow, type WriteContext } from '@/shared/db/repository';
import { t } from '@/shared/i18n';
import { BOOTSTRAP_UPDATED_AT } from '@/shared/sync/time';
import type { SyncRow } from '@/shared/sync/types';
import { itemId, presetCategoryId } from './ids';
import { capitalizeFirst, cleanName, ITEM_NAME_MAX, nameKey } from './names';
import { byPlaceThenName, reorderWithSlots, SORT_STEP } from './order';
import { CATEGORY_PRESETS } from './presets';
import type { CategoryRow, ItemRow } from './tables';

export const CATEGORY_NAME_MAX = 50;

export type HouseholdContext = WriteContext & { householdId: string };

/**
 * Legt die vorbelegten Kategorien an, falls dieser Haushalt noch gar keine hat (auch keine gelöschten).
 * Feste IDs + sehr alte Änderungszeit wie beim Haushalt (docs/DATENBANK.md, Abschnitt 2): Legen zwei Geräte
 * sie gleichzeitig an, entstehen identische Zeilen; echte Änderungen anderer Geräte gewinnen immer.
 * Rückgabe: true, wenn angelegt wurde.
 */
export async function seedCategoryPresets(db: HomebaseDB, ctx: HouseholdContext, now = new Date()): Promise<boolean> {
  const existing = await db.rows('categories').where('household_id').equals(ctx.householdId).count();
  if (existing > 0) return false;
  for (const row of categoryPresetRows(ctx, now)) await putRow(db, 'categories', row);
  return true;
}

/** Die Vorlagen als fertige Zeilen (auch für den Import in einen noch leeren Haushalt) */
export function categoryPresetRows(ctx: HouseholdContext, now: Date): SyncRow[] {
  return CATEGORY_PRESETS.map((preset, index) => ({
    id: presetCategoryId(ctx.householdId, preset.key),
    household_id: ctx.householdId,
    name: t(preset.name),
    sort_order: (index + 1) * 10,
    icon: preset.icon,
    created_by: ctx.userId,
    created_at: now.toISOString(),
    updated_at: BOOTSTRAP_UPDATED_AT,
    deleted_at: null,
  }));
}

/** Kategorie für neue Artikel: „Sonstiges“, falls vorhanden und nicht gelöscht */
async function fallbackCategoryId(db: HomebaseDB, householdId: string): Promise<string | null> {
  const id = presetCategoryId(householdId, 'sonstiges');
  const row = await db.rows('categories').get(id);
  return row && !row.deleted_at ? id : null;
}

/**
 * Merkt sich einen Artikel beim Hinzufügen zu einer Liste (feste ID aus Haushalt + Name):
 * - neu → anlegen (erster Buchstabe groß, Kategorie „Sonstiges“, bis man sie ändert),
 * - bekannt → Häufigkeit +1, zuletzt benutzt; ein gelöschter bekannter Artikel wird wiederhergestellt.
 *   War er umbenannt (umgezogen) und dieses Gerät weiß das, wird er bewusst wiederbelebt: Wer nach
 *   „Milch“ → „Hafermilch“ wieder „Milch“ eintippt, will normale Milch. merged_at bleibt als Nachweis,
 *   dass der Umzug bekannt war (sonst würde der Server-Trigger aus 0005 die Änderung als veraltet ansehen).
 * Der Anzeigename eines bekannten Artikels bleibt, wie er ist.
 */
export async function rememberItem(
  db: HomebaseDB,
  ctx: HouseholdContext,
  input: { name: string },
  now = new Date(),
): Promise<ItemRow> {
  const name = cleanName(input.name).slice(0, ITEM_NAME_MAX);
  const key = nameKey(name);
  if (!key) throw new Error('Artikelname fehlt');
  const id = itemId(ctx.householdId, key);
  const existing = (await db.rows('items').get(id)) as ItemRow | undefined;
  const usedAt = now.toISOString();

  if (existing) {
    const updated = await updateRow(
      db,
      'items',
      id,
      { deleted_at: null, merged_into: null, use_count: existing.use_count + 1, last_used_at: usedAt },
      now,
    );
    return updated as ItemRow;
  }
  const created = await createRow(
    db,
    'items',
    {
      id,
      name: capitalizeFirst(name),
      name_key: key,
      category_id: await fallbackCategoryId(db, ctx.householdId),
      default_quantity: null,
      default_unit: null,
      is_favorite: false,
      use_count: 1,
      last_used_at: usedAt,
      sort_order: null,
      merged_into: null,
      merged_at: null,
      default_store_id: null,
    },
    ctx,
    now,
  );
  return created as ItemRow;
}

export type RenameResult =
  | { status: 'unchanged'; item: ItemRow }
  /** gleicher Schlüssel: nur der Anzeigename hat sich geändert */
  | { status: 'renamed'; item: ItemRow }
  /** anderer Schlüssel: Umzug auf den Artikel mit dem neuen Namen; Einträge muss das Modul umhängen */
  | { status: 'moved'; item: ItemRow; from: ItemRow };

/**
 * Artikel umbenennen (entschieden 2026-12-13: jede Änderung erlaubt).
 * Die ID hängt am Namen. Ändert sich nur Groß-/Kleinschreibung oder Leerzeichen, bleibt der Artikel derselbe.
 * Sonst zieht er um: Der Artikel mit dem neuen Namen wird angelegt (oder ein vorhandener/gelöschter übernommen)
 * und erbt Kategorie, Favorit, Platz und Häufigkeit; der alte zeigt per merged_into darauf und ist gelöscht.
 * Danach muss jedes Modul, das auf Artikel verweist, seine Einträge umhängen (Einkauf: repairMergedEntries).
 */
export async function renameItem(
  db: HomebaseDB,
  ctx: HouseholdContext,
  id: string,
  newName: string,
  now = new Date(),
): Promise<RenameResult> {
  const name = cleanName(newName).slice(0, ITEM_NAME_MAX);
  const key = nameKey(name);
  if (!key) throw new Error('Artikelname fehlt');
  const old = (await db.rows('items').get(id)) as ItemRow | undefined;
  if (!old || old.household_id !== ctx.householdId) throw new Error('Artikel nicht gefunden');

  if (key === old.name_key) {
    if (name === old.name) return { status: 'unchanged', item: old };
    // name_key bewusst nicht mitschicken: er ist unveränderlich (Server hält ihn ohnehin fest)
    const renamed = (await updateRow(db, 'items', id, { name }, now)) as ItemRow;
    return { status: 'renamed', item: renamed };
  }

  const targetId = itemId(ctx.householdId, key);
  const target = (await db.rows('items').get(targetId)) as ItemRow | undefined;
  const lastUsed = [old.last_used_at, target?.last_used_at].filter(Boolean).sort().pop() ?? null;
  let item: ItemRow;
  if (!target) {
    item = (await createRow(
      db,
      'items',
      {
        id: targetId,
        name,
        name_key: key,
        category_id: old.category_id,
        default_quantity: old.default_quantity,
        default_unit: old.default_unit,
        is_favorite: old.is_favorite,
        use_count: old.use_count,
        last_used_at: lastUsed,
        sort_order: old.sort_order ?? null,
        merged_into: null,
        merged_at: null,
        default_store_id: old.default_store_id ?? null,
        image_path: old.image_path ?? null,
        shelf_life_days: old.shelf_life_days ?? null,
        is_staple: old.is_staple ?? null,
      },
      ctx,
      now,
    )) as ItemRow;
  } else {
    // Vorhandenen Artikel übernehmen. War er gelöscht, zählen die Einstellungen des umbenannten Artikels.
    const wasActive = !target.deleted_at;
    item = (await updateRow(
      db,
      'items',
      targetId,
      {
        name,
        deleted_at: null,
        merged_into: null,
        is_favorite: target.is_favorite || old.is_favorite,
        category_id: wasActive ? (target.category_id ?? old.category_id) : old.category_id,
        sort_order: wasActive ? (target.sort_order ?? old.sort_order ?? null) : (old.sort_order ?? null),
        default_store_id: wasActive
          ? (target.default_store_id ?? old.default_store_id ?? null)
          : (old.default_store_id ?? null),
        // Foto: wie Kategorie und Geschäft (das Ziel behält sein eigenes, sonst kommt das vom alten Artikel)
        image_path: wasActive ? (target.image_path ?? old.image_path ?? null) : (old.image_path ?? null),
        shelf_life_days: wasActive
          ? (target.shelf_life_days ?? old.shelf_life_days ?? null)
          : (old.shelf_life_days ?? null),
        is_staple: wasActive ? (target.is_staple ?? old.is_staple ?? null) : (old.is_staple ?? null),
        use_count: target.use_count + old.use_count,
        last_used_at: lastUsed,
      },
      now,
    )) as ItemRow;
  }
  const stamp = now.toISOString();
  const from = (await updateRow(
    db,
    'items',
    id,
    { merged_into: targetId, merged_at: stamp, deleted_at: stamp },
    now,
  )) as ItemRow;
  return { status: 'moved', item, from };
}

/**
 * Folgt der Umzugskette (merged_into) bis zum Artikel, der noch gilt. Schutz gegen Kreise und sehr lange Ketten.
 * Fehlt ein Glied lokal (noch nicht geladen), bleibt es beim letzten bekannten Artikel: Der Eintrag rückt so weit
 * vor, wie dieses Gerät die Kette kennt, und den Rest erledigt die nächste Reparatur, sobald das Glied ankommt.
 */
export function resolveMergedItem(id: string, byId: ReadonlyMap<string, ItemRow>): string {
  let current = byId.get(id);
  const seen = new Set<string>();
  while (current?.merged_into && !seen.has(current.id) && seen.size < 20) {
    seen.add(current.id);
    const next = byId.get(current.merged_into);
    if (!next) return current.id;
    current = next;
  }
  return current?.id ?? id;
}

/** Platznummern neu vergeben und nur geänderte Zeilen speichern */
async function writeOrder(db: HomebaseDB, table: string, ordered: readonly string[], now: Date) {
  const rows = await db.rows(table).bulkGet([...ordered]);
  for (const [index, id] of ordered.entries()) {
    const row = rows[index];
    const place = (index + 1) * SORT_STEP;
    if (row && row.sort_order !== place) await updateRow(db, table, id, { sort_order: place }, now);
  }
}

/**
 * Artikel einer Kategorie neu ordnen (gilt für alle Listen des Haushalts). `shownNewOrder`: die in der Liste
 * gezeigten Artikel in der neuen Reihenfolge; alle anderen Artikel der Kategorie behalten ihren Platz.
 * Gezeigte Artikel, deren eigene Kategorie abweicht (der Eintrag steht in einer anderen Kategorie als der
 * Artikel), zählen hier mit: Sonst landeten sie immer am Ende, egal wohin man sie zieht.
 */
export async function reorderItems(
  db: HomebaseDB,
  householdId: string,
  categoryId: string | null,
  shownNewOrder: readonly string[],
  now = new Date(),
) {
  const shown = new Set(shownNewOrder);
  const items = ((await db.rows('items').where('household_id').equals(householdId).toArray()) as ItemRow[])
    .filter((i) => shown.has(i.id) || (!i.deleted_at && (i.category_id ?? null) === categoryId))
    .sort(byPlaceThenName);
  await writeOrder(db, 'items', reorderWithSlots(items.map((i) => i.id), shownNewOrder), now);
}

/** Kategorien neu ordnen (Supermarkt-Reihenfolge); nicht gezeigte behalten ihren Platz. */
export async function reorderCategories(
  db: HomebaseDB,
  householdId: string,
  shownNewOrder: readonly string[],
  now = new Date(),
) {
  const all = (await activeCategories(db, householdId)).map((c) => c.id);
  await writeOrder(db, 'categories', reorderWithSlots(all, shownNewOrder), now);
}

export async function activeCategories(db: HomebaseDB, householdId: string): Promise<CategoryRow[]> {
  return ((await db.rows('categories').where('household_id').equals(householdId).toArray()) as CategoryRow[])
    .filter((c) => !c.deleted_at)
    .sort(byPlaceThenName);
}

export function cleanCategoryName(name: string): string {
  return cleanName(name).slice(0, CATEGORY_NAME_MAX);
}

/** Eigene Kategorie anlegen; sie kommt vor „Sonstiges“ (das bleibt am Ende). */
export async function createCategory(
  db: HomebaseDB,
  ctx: HouseholdContext,
  input: { name: string; icon: string | null },
  now = new Date(),
): Promise<CategoryRow> {
  // wie bei Artikeln: erster Buchstabe groß, wenn das erste Wort ganz klein ist (nur beim Anlegen)
  const name = capitalizeFirst(cleanCategoryName(input.name));
  if (!name) throw new Error('Kategoriename fehlt');
  const existing = await activeCategories(db, ctx.householdId);
  const created = (await createRow(
    db,
    'categories',
    { name, icon: input.icon, sort_order: ((existing.at(-1)?.sort_order ?? 0) + SORT_STEP) },
    ctx,
    now,
  )) as CategoryRow;
  const otherId = presetCategoryId(ctx.householdId, 'sonstiges');
  const ids = existing.map((c) => c.id);
  const at = ids.indexOf(otherId);
  if (at >= 0) {
    ids.splice(at, 0, created.id);
    await writeOrder(db, 'categories', ids, now);
  }
  return ((await db.rows('categories').get(created.id)) as CategoryRow) ?? created;
}

export function updateCategory(
  db: HomebaseDB,
  id: string,
  patch: { name?: string; icon?: string | null },
  now = new Date(),
) {
  const clean = { ...patch, ...(patch.name !== undefined ? { name: cleanCategoryName(patch.name) } : {}) };
  if (clean.name === '') throw new Error('Kategoriename fehlt');
  return updateRow(db, 'categories', id, clean, now);
}

/** ID von „Sonstiges“ (wird nie gelöscht) */
export function otherCategoryId(householdId: string): string {
  return presetCategoryId(householdId, 'sonstiges');
}

export function setItemFavorite(db: HomebaseDB, id: string, favorite: boolean, now = new Date()) {
  return updateRow(db, 'items', id, { is_favorite: favorite }, now);
}

/** Kategorie eines Artikels merken (beim nächsten Mal landet er gleich richtig). */
export function setItemCategory(db: HomebaseDB, id: string, categoryId: string | null, now = new Date()) {
  return updateRow(db, 'items', id, { category_id: categoryId }, now);
}

/** Haltbarkeit des Artikels in Tagen (1 bis 3650, Migration 0010); null = unbekannt */
export const SHELF_LIFE_MAX = 3650;
export function setItemShelfLife(db: HomebaseDB, id: string, days: number | null, now = new Date()) {
  return updateRow(db, 'items', id, { shelf_life_days: days }, now);
}

/** „Haben wir immer da“ (Migration 0023): kommt aus Rezepten nie von selbst auf die Liste */
export function setItemStaple(db: HomebaseDB, id: string, staple: boolean, now = new Date()) {
  return updateRow(db, 'items', id, { is_staple: staple ? true : null }, now);
}
