import { v5 } from 'uuid';
import type { HouseholdContext } from '@/shared/catalog/repository';
import { capitalizeFirst, cleanName } from '@/shared/catalog/names';
import { byPlaceThenName, reorderWithSlots, SORT_STEP } from '@/shared/catalog/order';
import type { HomebaseDB } from '@/shared/db/database';
import { createRow, putRow, restoreRow, softDeleteRow, updateRow } from '@/shared/db/repository';
import { HOMEBASE_ID_NAMESPACE } from '@/shared/household/ids';
import { t, type TextKey } from '@/shared/i18n';
import { BOOTSTRAP_UPDATED_AT } from '@/shared/sync/time';
import type { SyncRow } from '@/shared/sync/types';
import { PRIORITY_NAME_MAX, type PriorityColor, type PriorityRow, type ShoppingEntryRow } from './tables';

/**
 * Prioritäten im Einkauf (Phase 3c, docs/VISION.md 4a).
 *
 * - Die Priorität hängt am EINTRAG. Leer (priority_id = null) bedeutet „Normal“.
 * - Eigene Prioritäten mit drei Vorlagen. Die Vorlagen haben feste IDs (wie die Kategorien), damit zwei
 *   Geräte sie nicht doppelt anlegen. „Normal“ ist fest: lässt sich umbenennen, aber nicht löschen.
 * - Zeigt ein Eintrag auf eine gelöschte (oder noch unbekannte) Priorität, gilt er als „Normal“.
 *   Beim Löschen einer Priorität wird deshalb nichts umgeschrieben; „Rückgängig“ stellt alles wieder her.
 * - Stufe: Was in der Reihenfolge VOR „Normal“ steht, ist wichtiger (fällt in der Liste auf), was danach
 *   steht, ist weniger wichtig (kleiner Hinweis). „Normal“ selbst zeigt nichts an.
 */

export type PriorityPreset = { key: 'dringend' | 'normal' | 'optional'; name: TextKey; color: PriorityColor; icon: string };

export const PRIORITY_PRESETS: readonly PriorityPreset[] = [
  { key: 'dringend', name: 'shopping.priority.preset.dringend', color: 'rot', icon: 'flame' },
  { key: 'normal', name: 'shopping.priority.preset.normal', color: 'grau', icon: 'circle' },
  { key: 'optional', name: 'shopping.priority.preset.optional', color: 'blau', icon: 'arrow-down' },
];

export function presetPriorityId(householdId: string, key: PriorityPreset['key']): string {
  return v5(`${householdId.toLowerCase()}:priority:${key}`, HOMEBASE_ID_NAMESPACE);
}

/** „Normal“ (fest, wird nie gelöscht) */
export function normalPriorityId(householdId: string): string {
  return presetPriorityId(householdId, 'normal');
}

/**
 * Legt die drei Vorlagen an, falls der Haushalt noch gar keine Prioritäten hat (auch keine gelöschten).
 * Feste IDs + sehr alte Änderungszeit: zwei Geräte erzeugen identische Zeilen, echte Änderungen gewinnen.
 */
export async function seedPriorityPresets(db: HomebaseDB, ctx: HouseholdContext, now = new Date()): Promise<boolean> {
  const existing = await db.rows('shopping_priorities').where('household_id').equals(ctx.householdId).count();
  if (existing > 0) return false;
  for (const row of priorityPresetRows(ctx, now)) await putRow(db, 'shopping_priorities', row);
  return true;
}

/** Die Vorlagen als fertige Zeilen (auch für den Import in einen noch leeren Haushalt) */
export function priorityPresetRows(ctx: HouseholdContext, now: Date): SyncRow[] {
  return PRIORITY_PRESETS.map((preset, index) => ({
    id: presetPriorityId(ctx.householdId, preset.key),
    household_id: ctx.householdId,
    name: t(preset.name),
    sort_order: (index + 1) * SORT_STEP,
    color: preset.color,
    icon: preset.icon,
    created_by: ctx.userId,
    created_at: now.toISOString(),
    updated_at: BOOTSTRAP_UPDATED_AT,
    deleted_at: null,
  }));
}

/** Nicht gelöschte Prioritäten in ihrer Reihenfolge */
export function activePriorities(rows: readonly PriorityRow[]): PriorityRow[] {
  return rows.filter((p) => !p.deleted_at).sort(byPlaceThenName);
}

export type PriorityLevel = 'high' | 'normal' | 'low';

/** Sicht auf die Prioritäten eines Haushalts: wer gilt, welche Stufe hat sie, was ist „Normal“ */
export type PriorityInfo = {
  /** aktive Prioritäten in Reihenfolge */
  list: PriorityRow[];
  normalId: string;
  byId: ReadonlyMap<string, PriorityRow>;
};

export function priorityInfo(rows: readonly PriorityRow[], householdId: string): PriorityInfo {
  const list = activePriorities(rows);
  return { list, normalId: normalPriorityId(householdId), byId: new Map(list.map((p) => [p.id, p])) };
}

/** Priorität, die für einen Eintrag gilt: seine eigene, falls es sie (noch) gibt, sonst „Normal“ */
export function effectivePriorityId(entry: Pick<ShoppingEntryRow, 'priority_id'>, info: PriorityInfo): string {
  const id = entry.priority_id ?? null;
  return id && info.byId.has(id) ? id : info.normalId;
}

export function priorityLevel(priorityId: string, info: PriorityInfo): PriorityLevel {
  if (priorityId === info.normalId) return 'normal';
  const priority = info.byId.get(priorityId);
  if (!priority) return 'normal';
  const normalPlace = info.byId.get(info.normalId)?.sort_order ?? (PRIORITY_PRESETS.findIndex((p) => p.key === 'normal') + 1) * SORT_STEP;
  const index = info.list.indexOf(priority);
  const normalIndex = info.list.findIndex((p) => p.id === info.normalId);
  // Reihenfolge entscheidet (bei gleicher Platznummer der Name, wie in der Anzeige)
  if (normalIndex >= 0) return index < normalIndex ? 'high' : 'low';
  return priority.sort_order < normalPlace ? 'high' : 'low';
}

/**
 * Priorität für „!Milch“: die Vorlage „Dringend“, solange es sie gibt; sonst die erste Priorität vor „Normal“.
 * null = keine wichtigere Priorität vorhanden (dann bleibt es bei Normal).
 */
export function urgentPriorityId(info: PriorityInfo, householdId: string): string | null {
  const preset = presetPriorityId(householdId, 'dringend');
  if (info.byId.has(preset)) return preset;
  return info.list.find((p) => priorityLevel(p.id, info) === 'high')?.id ?? null;
}

/** Wert für die Spalte priority_id: „Normal“ wird als leer gespeichert (passt auch für ältere App-Versionen) */
export function storedPriorityId(priorityId: string | null, householdId: string): string | null {
  return !priorityId || priorityId === normalPriorityId(householdId) ? null : priorityId;
}

export function cleanPriorityName(name: string): string {
  return cleanName(name).slice(0, PRIORITY_NAME_MAX);
}

export type PriorityInput = { name: string; color: PriorityColor; icon: string | null };

/** Neue Priorität kommt ans Ende (am wenigsten wichtig); verschieben geht danach per Griff. */
export async function createPriority(
  db: HomebaseDB,
  ctx: HouseholdContext,
  input: PriorityInput,
  now = new Date(),
): Promise<PriorityRow> {
  const name = capitalizeFirst(cleanPriorityName(input.name));
  if (!name) throw new Error('Name der Priorität fehlt');
  const rows = (await db.rows('shopping_priorities').where('household_id').equals(ctx.householdId).toArray()) as PriorityRow[];
  const last = activePriorities(rows).at(-1)?.sort_order ?? 0;
  return (await createRow(
    db,
    'shopping_priorities',
    { name, color: input.color, icon: input.icon, sort_order: last + SORT_STEP },
    ctx,
    now,
  )) as PriorityRow;
}

export function updatePriority(db: HomebaseDB, id: string, patch: Partial<PriorityInput>, now = new Date()) {
  const clean = { ...patch, ...(patch.name !== undefined ? { name: cleanPriorityName(patch.name) } : {}) };
  if (clean.name === '') throw new Error('Name der Priorität fehlt');
  return updateRow(db, 'shopping_priorities', id, clean, now);
}

/** Löschen (Soft Delete). Einträge bleiben unverändert und gelten ab jetzt als „Normal“. */
export async function deletePriority(db: HomebaseDB, householdId: string, id: string, now = new Date()) {
  if (id === normalPriorityId(householdId)) throw new Error('„Normal“ kann nicht gelöscht werden');
  await softDeleteRow(db, 'shopping_priorities', id, now);
}

export function restorePriority(db: HomebaseDB, id: string, now = new Date()) {
  return restoreRow(db, 'shopping_priorities', id, now);
}

/** Prioritäten neu ordnen; nur geänderte Platznummern werden gespeichert */
export async function reorderPriorities(db: HomebaseDB, householdId: string, shownNewOrder: readonly string[], now = new Date()) {
  const rows = (await db.rows('shopping_priorities').where('household_id').equals(householdId).toArray()) as PriorityRow[];
  const all = activePriorities(rows);
  const ordered = reorderWithSlots(
    all.map((p) => p.id),
    shownNewOrder,
  );
  const byId = new Map(all.map((p) => [p.id, p]));
  for (const [index, id] of ordered.entries()) {
    const place = (index + 1) * SORT_STEP;
    if (byId.get(id)?.sort_order !== place) await updateRow(db, 'shopping_priorities', id, { sort_order: place }, now);
  }
}
