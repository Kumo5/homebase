import { z } from 'zod';
import type { HomebaseDB } from '@/shared/db/database';
import { nextUpdatedAt, updateRow } from '@/shared/db/repository';
import { AppError } from '@/shared/errors/errors';
import { compareTs } from '@/shared/sync/time';
import type { SyncRow } from '@/shared/sync/types';
import type { ModuleManifest } from './types';

/**
 * Eigene Anordnung von Startseite, Handy-Leiste und Seitenleiste (Wünsche vom 2026-12-23 und 2026-12-24). Gespeichert im eigenen Profil unter
 * `settings.layout`: gilt auf allen Geräten des Kontos, andere Mitglieder können es nicht lesen (RLS auf profiles).
 * Seit dem kleinen Schritt danach gehört auch der Name für die Begrüßung dazu. Sonst stehen nur Modul-IDs darin. Unbekannte IDs (neuere App-Version auf einem anderen Gerät) bleiben erhalten.
 */
export type Layout = {
  /** Reihenfolge der Kacheln; was fehlt, kommt in der Standard-Reihenfolge dahinter */
  tileOrder: string[];
  /** auf der Startseite ausgeblendete Kacheln (der Bereich selbst bleibt erreichbar) */
  hiddenTiles: string[];
  /** Bereiche in der unteren Leiste (Handy); null = noch nie angepasst, dann gilt der Standard */
  bar: string[] | null;
  /** Bereiche in der Seitenleiste (iPad/PC), unabhängig vom Handy; null = noch nie angepasst, dann stehen alle da */
  side: string[] | null;
  /** eigener Name für die Begrüßung; null = Anzeigename aus dem Haushalt */
  name: string | null;
};

/** Zwischen „Start“ und „Alle“ passen auf dem Handy höchstens drei Bereiche */
export const MAX_BAR_ITEMS = 3;

const ids = z.array(z.string()).transform((list) => [...new Set(list)]);
const layoutSchema = z.object({
  tileOrder: ids.catch([]),
  hiddenTiles: ids.catch([]),
  bar: ids.nullable().catch(null),
  side: ids.nullable().catch(null),
  name: z.string().trim().min(1).max(50).nullable().catch(null),
});

const asRecord = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};

/** Liest die Anordnung aus `profiles.settings`; Fehlendes oder Beschädigtes fällt auf den Standard zurück */
export function readLayout(settings: unknown): Layout {
  return layoutSchema.parse(asRecord(asRecord(settings).layout));
}

/** Ändert nur die Anordnung; alle anderen Einstellungen im Profil bleiben, wie sie sind. */
export async function changeLayout(
  db: HomebaseDB,
  userId: string,
  change: (current: Layout) => Partial<Layout>,
  now: Date = new Date(),
): Promise<void> {
  await db.transaction('rw', db.rows('profiles'), db._outbox, async () => {
    const profile = await db.rows('profiles').get(userId);
    // Das Profil kommt mit dem ersten Abgleich. Kein Ersatz anlegen: Er würde das echte überschreiben
    if (!profile) throw new AppError('error.unknown');
    const settings = asRecord(profile.settings);
    const before = asRecord(settings.layout);
    const patch = change(readLayout(settings));
    const at: Record<string, unknown> = { ...asRecord(before.at) };
    for (const field of Object.keys(patch)) at[field] = nextUpdatedAt(changedAt(before, field), now);
    const layout = { ...before, ...patch, at };
    await updateRow(db, 'profiles', userId, { settings: { ...settings, layout } }, now);
  });
}

const FIELDS = ['tileOrder', 'hiddenTiles', 'bar', 'side', 'name'] as const;

/** Wann wurde dieses Feld zuletzt geändert? (`layout.at.<feld>`) */
function changedAt(layout: Record<string, unknown>, field: string): string | undefined {
  const value = asRecord(layout.at)[field];
  return typeof value === 'string' && !Number.isNaN(Date.parse(value)) ? value : undefined;
}

/**
 * Zwei Geräte haben ihr Profil geändert, ohne voneinander zu wissen (`onCollision` der Sync-Engine, docs/SYNC.md 4g):
 * Je Feld gilt die neuere Änderung. Alles andere kommt vom Server, denn dieses Gerät ändert im Profil nur die Anordnung.
 * null = hier ist nichts neuer, die Fassung vom Server gilt.
 */
export function mergeProfiles(mine: SyncRow, server: SyncRow): SyncRow | null {
  const serverSettings = asRecord(server.settings);
  const ours = asRecord(asRecord(mine.settings).layout);
  const theirs = asRecord(serverSettings.layout);
  const layout: Record<string, unknown> = { ...theirs };
  const at: Record<string, unknown> = { ...asRecord(theirs.at) };
  let kept = false;
  for (const field of FIELDS) {
    const own = changedAt(ours, field);
    const other = changedAt(theirs, field);
    if (!own || (other && compareTs(own, other) <= 0)) continue;
    layout[field] = ours[field];
    at[field] = own;
    kept = true;
  }
  if (!kept) return null;
  const newest = compareTs(mine.updated_at, server.updated_at) > 0 ? mine.updated_at : server.updated_at;
  return { ...server, settings: { ...serverSettings, layout: { ...layout, at } }, updated_at: nextUpdatedAt(newest) };
}

export async function onProfileCollision(db: HomebaseDB, mine: SyncRow, server: SyncRow | null): Promise<'server' | 'newer'> {
  if (!server) return 'newer';
  const merged = mergeProfiles(mine, server);
  if (!merged) return 'server';
  await db.rows('profiles').put(merged);
  await db._outbox.update(['profiles', merged.id], { updated_at: merged.updated_at });
  return 'newer';
}

/** Gespeicherte Reihenfolge, fehlende IDs dahinter (z. B. ein neuer Bereich nach einem Update) */
export function fullOrder(saved: readonly string[], known: readonly string[]): string[] {
  return [...saved, ...known.filter((id) => !saved.includes(id))];
}

/** Sortiert Module nach der gespeicherten Reihenfolge */
export function sortBySaved<M extends { id: string }>(modules: readonly M[], saved: readonly string[]): M[] {
  const order = fullOrder(saved, modules.map((m) => m.id));
  return [...modules].sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
}

/**
 * Übernimmt eine neue Reihenfolge der gerade sichtbaren IDs. Alle anderen (ausgeblendet oder diesem Gerät unbekannt)
 * behalten ihren Platz.
 */
export function mergeOrder(order: readonly string[], moved: readonly string[]): string[] {
  const queue = [...moved];
  return order.map((id) => (moved.includes(id) ? queue.shift()! : id));
}

export function toggleId(list: readonly string[], id: string, on: boolean): string[] {
  const rest = list.filter((x) => x !== id);
  return on ? [...rest, id] : rest;
}

type BarModule = Pick<ModuleManifest, 'id' | 'nav'>;

/** Standard der Leiste aus ALLEN Modulen, auch den auf diesem Gerät abgeschalteten */
export function defaultBar(modules: readonly Pick<ModuleManifest, 'id' | 'nav' | 'order'>[]): string[] {
  return modules
    .filter((m) => m.nav === 'primary')
    .sort((a, b) => a.order - b.order)
    .map((m) => m.id);
}

/** Was in der Leiste steht (ohne „Start“ und „Alle“). `areas` = alle Bereiche, die dieses Gerät anzeigt, sortiert */
export function barAreas<M extends BarModule>(areas: readonly M[], bar: readonly string[] | null): M[] {
  const chosen =
    bar === null
      ? areas.filter((m) => m.nav === 'primary')
      : bar.flatMap((id) => areas.find((m) => m.id === id) ?? []);
  return chosen.slice(0, MAX_BAR_ITEMS);
}

/**
 * Neue Belegung der Leiste speichern. Auf diesem Gerät nicht angezeigte Bereiche (in den Einstellungen ausgeblendet
 * oder unbekannt) bleiben dahinter gemerkt, solange Platz ist.
 */
export function nextBar(
  areas: readonly BarModule[],
  /** bisherige Belegung; noch nie angepasst: `defaultBar` */
  bar: readonly string[],
  shown: readonly string[],
): string[] {
  const elsewhere = bar.filter((id) => !areas.some((m) => m.id === id));
  return [...new Set([...shown, ...elsewhere])].slice(0, MAX_BAR_ITEMS);
}

/** Standard der Seitenleiste: alle Bereiche, auch die auf diesem Gerät abgeschalteten */
export function defaultSide(modules: readonly Pick<ModuleManifest, 'id' | 'nav' | 'order'>[]): string[] {
  const more = modules.filter((m) => m.nav === 'more').sort((a, b) => a.order - b.order);
  return [...defaultBar(modules), ...more.map((m) => m.id)];
}

/** Was in der Seitenleiste steht (ohne „Start“, „Alle“ und „Einstellungen“) */
export function sideAreas<M extends BarModule>(areas: readonly M[], side: readonly string[] | null): M[] {
  return side === null ? [...areas] : side.flatMap((id) => areas.find((m) => m.id === id) ?? []);
}

/** Neue Belegung der Seitenleiste speichern. Auf diesem Gerät nicht angezeigte Bereiche behalten ihren Platz. */
export function nextSide(areas: readonly BarModule[], side: readonly string[], shown: readonly string[]): string[] {
  const kept = side.filter((id) => shown.includes(id) || !areas.some((m) => m.id === id));
  return mergeOrder([...kept, ...shown.filter((id) => !side.includes(id))], shown);
}
