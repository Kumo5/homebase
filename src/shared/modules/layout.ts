import { z } from 'zod';
import type { HomebaseDB } from '@/shared/db/database';
import { nextUpdatedAt, updateRow } from '@/shared/db/repository';
import { AppError } from '@/shared/errors/errors';
import { compareTs } from '@/shared/sync/time';
import type { SyncRow } from '@/shared/sync/types';
import type { ModuleManifest, TileSize } from './types';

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
  /** Karte „Heute“ als Kachel auf iPad und PC; anfangs aus */
  tilesToday: boolean;
  /** selbst gewählte Größen der Kacheln, je Bereich; was fehlt, hat seine Startgröße (`tileSizeOf`) */
  tileSizes: Record<string, string>;
  /** Symbole auf der Startseite am Handy, unabhängig von den Kacheln auf iPad und PC (docs/VISION.md 6.6b) */
  phoneOrder: string[];
  phoneHidden: string[];
  /** Symbole je Reihe am Handy */
  phoneColumns: PhoneColumns;
  /** Zahlen und Punkte an den Symbolen */
  phoneMarks: boolean;
  /** Karte „Heute“ über den Symbolen; anfangs aus */
  phoneToday: boolean;
  /** Bereiche in der unteren Leiste (Handy); null = noch nie angepasst, dann gilt der Standard */
  bar: string[] | null;
  /** Bereiche in der Seitenleiste (iPad/PC), unabhängig vom Handy; null = noch nie angepasst, dann stehen alle da */
  side: string[] | null;
  /** Welche Bereiche gab es, als die Leiste zuletzt angepasst wurde? Später dazugekommene erscheinen einmalig (withNew) */
  barKnown: string[] | null;
  sideKnown: string[] | null;
  /** eigener Name für die Begrüßung; null = Anzeigename aus dem Haushalt */
  name: string | null;
  /** ab wann die Startseite wieder an den Export erinnert (shared/db/exportReminder.ts) */
  exportDue?: string;
};

/** So viele Symbole passen am Handy nebeneinander, ohne dass Namen und Tippflächen zu klein werden */
export const PHONE_COLUMNS = [3, 4, 5] as const;
export type PhoneColumns = (typeof PHONE_COLUMNS)[number];

/** Neben „Start“ passen auf dem Handy höchstens vier Bereiche */
export const MAX_BAR_ITEMS = 4;

const ids = z.array(z.string()).transform((list) => [...new Set(list)]);
const layoutSchema = z.object({
  tileOrder: ids.catch([]),
  hiddenTiles: ids.catch([]),
  tilesToday: z.boolean().catch(false),
  tileSizes: z.record(z.string(), z.string()).catch({}),
  phoneOrder: ids.catch([]),
  phoneHidden: ids.catch([]),
  phoneColumns: z.literal(PHONE_COLUMNS).catch(4),
  phoneMarks: z.boolean().catch(true),
  phoneToday: z.boolean().catch(false),
  bar: ids.nullable().catch(null),
  side: ids.nullable().catch(null),
  barKnown: ids.nullable().catch(null),
  sideKnown: ids.nullable().catch(null),
  name: z.string().trim().min(1).max(50).nullable().catch(null),
  exportDue: z.string().max(20).optional().catch(undefined),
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

const FIELDS = [
  'tileOrder',
  'hiddenTiles',
  'tilesToday',
  'tileSizes',
  'phoneOrder',
  'phoneHidden',
  'phoneColumns',
  'phoneMarks',
  'phoneToday',
  'bar',
  'side',
  'barKnown',
  'sideKnown',
  'name',
  'exportDue',
] as const satisfies readonly (keyof Layout)[];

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
  // Was ein Gerät schon kannte, bleibt bekannt: Sonst käme ein dort entfernter neuer Bereich wieder
  for (const field of ['barKnown', 'sideKnown']) {
    const [a, b] = [ours[field], theirs[field]];
    if (Array.isArray(a) && Array.isArray(b)) layout[field] = [...new Set([...b, ...a])];
  }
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

/** Zeile mit Suchfeld und Plus: auf der Startseite ein Element wie jede Kachel (Wunsch vom 2026-12-25) */
export const SEARCH_TILE = 'search';

/** Karte „Heute“ als Kachel auf iPad und PC. Ob sie zu sehen ist, steht in `tilesToday`, nicht in `hiddenTiles`: Sie ist anfangs aus. */
export const TODAY_TILE = 'today';

/**
 * Reihenfolge der Startseite auf iPad und PC. Solange niemand sie verschoben hat, steht die Suche ganz oben und „Heute“ direkt darunter,
 * auch über einer schon eigenen Reihenfolge.
 */
export function homeOrder(saved: readonly string[], known: readonly string[]): string[] {
  const order = [...saved];
  if (known.includes(SEARCH_TILE) && !saved.includes(SEARCH_TILE)) order.unshift(SEARCH_TILE);
  if (known.includes(TODAY_TILE) && !saved.includes(TODAY_TILE)) order.splice(order.indexOf(SEARCH_TILE) + 1, 0, TODAY_TILE);
  return fullOrder(order, known);
}

/** Größe einer Kachel: die selbst gewählte, sonst die Startgröße. Was der Bereich (noch) nicht anbietet, zählt nicht. */
export function tileSizeOf(tile: Pick<ModuleManifest, 'id' | 'tileSizes' | 'tileStart'>, chosen: Readonly<Record<string, string>>): TileSize {
  return tile.tileSizes?.find((size) => size === chosen[tile.id]) ?? tile.tileStart ?? 'small';
}

/** Sortiert Module nach der gespeicherten Reihenfolge */
export function sortBySaved<M extends { id: string }>(modules: readonly M[], saved: readonly string[]): M[] {
  const order = homeOrder(saved, modules.map((m) => m.id));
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

/** Was in der Leiste steht (ohne „Start“). `areas` = alle Bereiche, die dieses Gerät anzeigt, sortiert */
export function barAreas<M extends BarModule>(areas: readonly M[], bar: readonly string[]): M[] {
  return sideAreas(areas, bar).slice(0, MAX_BAR_ITEMS);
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
export function sideAreas<M extends BarModule>(areas: readonly M[], side: readonly string[]): M[] {
  return side.flatMap((id) => areas.find((m) => m.id === id) ?? []);
}

/** Neue Belegung der Seitenleiste speichern. Auf diesem Gerät nicht angezeigte Bereiche behalten ihren Platz. */
export function nextSide(areas: readonly BarModule[], side: readonly string[], shown: readonly string[]): string[] {
  const kept = side.filter((id) => shown.includes(id) || !areas.some((m) => m.id === id));
  return mergeOrder([...kept, ...shown.filter((id) => !side.includes(id))], shown);
}

type AreaModules = readonly Pick<ModuleManifest, 'id' | 'nav' | 'order'>[];

/** Diese Bereiche gab es schon, bevor die App sich merkte, welche beim Anpassen bekannt waren */
const FIRST_AREAS = ['shopping', 'tasks', 'calendar', 'pantry', 'notes'];

/**
 * Kommt mit einem Update ein Bereich dazu, steht er auch in einer schon angepassten Leiste, und zwar am Ende und nur, wenn
 * Platz ist (Wunsch vom 2026-12-24). Gespeichert wird dabei nichts. Erst wer die Leiste ändert, macht ihn „bekannt“:
 * Herausgenommen bleibt er dann weg.
 */
function withNew(saved: readonly string[], known: readonly string[] | null, modules: AreaModules, max: number): string[] {
  const fresh = defaultSide(modules).filter((id) => !saved.includes(id) && !(known ?? FIRST_AREAS).includes(id));
  return [...saved, ...fresh.slice(0, Math.max(0, max - saved.length))];
}

export type Bars = Pick<Layout, 'bar' | 'side' | 'barKnown' | 'sideKnown'>;

/** Belegung der Handy-Leiste mit allem, was dazugekommen ist. `modules` = alle, auch hier abgeschaltete */
export const currentBar = (layout: Bars, modules: AreaModules): string[] =>
  layout.bar === null ? defaultBar(modules) : withNew(layout.bar, layout.barKnown, modules, MAX_BAR_ITEMS);

/** Dasselbe für die Seitenleiste */
export const currentSide = (layout: Bars, modules: AreaModules): string[] =>
  layout.side === null ? defaultSide(modules) : withNew(layout.side, layout.sideKnown, modules, Infinity);

/** Beim Anpassen mitspeichern. Was nur eine neuere App-Version kennt, bleibt erhalten. */
export const nowKnown = (known: readonly string[] | null, modules: AreaModules): string[] => [
  ...new Set([...(known ?? FIRST_AREAS), ...defaultSide(modules)]),
];
