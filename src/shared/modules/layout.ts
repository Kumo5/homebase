import { z } from 'zod';
import type { HomebaseDB } from '@/shared/db/database';
import { nextUpdatedAt, updateRow } from '@/shared/db/repository';
import { AppError } from '@/shared/errors/errors';
import { compareTs } from '@/shared/sync/time';
import type { SyncRow } from '@/shared/sync/types';
import type { ModuleManifest, TileSize } from './types';

/**
 * Eigene Anordnung von Startseite und Seitenleiste (Wünsche vom 2026-12-23, 2026-12-24 und 2026-12-26). Gespeichert im eigenen Profil unter
 * `settings.layout`: gilt auf allen Geräten des Kontos, andere Mitglieder können es nicht lesen (RLS auf profiles).
 * Es stehen nur Modul-IDs und Stufen darin. Unbekanntes (neuere App-Version auf einem anderen Gerät) bleibt erhalten, ebenso die Felder
 * `bar`, `barKnown` (frühere untere Leiste am Handy) und `name` (frühere Begrüßung): Sie werden nicht mehr gelesen und nie geändert.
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
  /** Elemente der Startseite am Handy (Bereiche, Suche, „Heute“, „Neu“), unabhängig von den Kacheln auf iPad und PC (docs/VISION.md 6.6b) */
  phoneOrder: string[];
  phoneHidden: string[];
  /** selbst gewählte Formen am Handy, je Element: Symbol oder Widget, Leiste, kompakt … (`phoneSizeOf`) */
  phoneSizes: Record<string, string>;
  /** Symbole je Reihe am Handy */
  phoneColumns: PhoneColumns;
  /** Zahlen und Punkte an den Symbolen */
  phoneMarks: boolean;
  /** Karte „Heute“ am Handy; anfangs aus. Wo sie steht, sagt `phoneOrder` */
  phoneToday: boolean;
  /** Bereiche in der Seitenleiste (iPad/PC), unabhängig vom Handy; null = noch nie angepasst, dann stehen alle da */
  side: string[] | null;
  /** Welche Bereiche gab es, als die Leiste zuletzt angepasst wurde? Später dazugekommene erscheinen einmalig (sideOf) */
  sideKnown: string[] | null;
  /** ab wann die Startseite wieder an den Export erinnert (shared/db/exportReminder.ts) */
  exportDue?: string;
};

/** So viele Symbole passen am Handy nebeneinander, ohne dass Namen und Tippflächen zu klein werden */
export const PHONE_COLUMNS = [3, 4, 5] as const;
export type PhoneColumns = (typeof PHONE_COLUMNS)[number];

const ids = z.array(z.string()).transform((list) => [...new Set(list)]);
const layoutSchema = z.object({
  tileOrder: ids.catch([]),
  hiddenTiles: ids.catch([]),
  tilesToday: z.boolean().catch(false),
  tileSizes: z.record(z.string(), z.string()).catch({}),
  phoneOrder: ids.catch([]),
  phoneHidden: ids.catch([]),
  phoneSizes: z.record(z.string(), z.string()).catch({}),
  phoneColumns: z.literal(PHONE_COLUMNS).catch(4),
  phoneMarks: z.boolean().catch(true),
  phoneToday: z.boolean().catch(false),
  side: ids.nullable().catch(null),
  sideKnown: ids.nullable().catch(null),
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
  'phoneSizes',
  'phoneColumns',
  'phoneMarks',
  'phoneToday',
  'side',
  'sideKnown',
  'exportDue',
  // Nicht mehr benutzt. Hat ein Gerät sie vor dem Update offline geändert, kommt das trotzdem noch an
  'bar',
  'barKnown',
  'name',
] as const satisfies readonly (keyof Layout | 'bar' | 'barKnown' | 'name')[];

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

/** „Neu“ (Schnell hinzufügen) auf der Startseite am Handy */
export const ADD_ITEM = 'add';

/** Reihenfolge am Handy: wie auf iPad und PC, dazu „Neu“ am Ende, solange es niemand verschoben hat */
export function phoneOrderOf(saved: readonly string[], areas: readonly string[]): string[] {
  const order = homeOrder(saved, [SEARCH_TILE, TODAY_TILE, ...areas]);
  return order.includes(ADD_ITEM) ? order : [...order, ADD_ITEM];
}

/** Formen der Elemente am Handy; die erste ist die Startform. „Neu“ und Bereiche ohne Widget gibt es nur als Symbol. */
export type PhoneSize = 'icon' | 'widget' | 'bar' | 'full' | 'compact';
export function phoneSizes(item: { id: string; hasWidget: boolean }): readonly PhoneSize[] {
  if (item.id === SEARCH_TILE) return ['bar', 'icon'];
  if (item.id === TODAY_TILE) return ['full', 'compact'];
  return item.hasWidget ? ['icon', 'widget'] : ['icon'];
}
export function phoneSizeOf(item: { id: string; hasWidget: boolean }, chosen: Readonly<Record<string, string>>): PhoneSize {
  const sizes = phoneSizes(item);
  return sizes.find((size) => size === chosen[item.id]) ?? sizes[0]!;
}

/** „Zurücksetzen“ am Handy und auf iPad/PC: nur die eigene Hälfte, Daten bleiben unberührt */
export const PHONE_START = { phoneOrder: [], phoneHidden: [], phoneSizes: {}, phoneColumns: 4, phoneMarks: true, phoneToday: false } satisfies Partial<Layout>;
export const TILES_START = { tileOrder: [], hiddenTiles: [], tileSizes: {}, tilesToday: false } satisfies Partial<Layout>;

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

type AreaModules = readonly Pick<ModuleManifest, 'id' | 'nav' | 'order'>[];

/** Standard der Seitenleiste: alle Bereiche, auch die auf diesem Gerät abgeschalteten */
export function defaultSide(modules: AreaModules): string[] {
  const of = (nav: ModuleManifest['nav']) => modules.filter((m) => m.nav === nav).sort((a, b) => a.order - b.order);
  return [...of('primary'), ...of('more')].map((m) => m.id);
}

/** Was in der Seitenleiste steht (ohne „Start“, „Alle“ und „Einstellungen“) */
export function sideAreas<M extends { id: string }>(areas: readonly M[], side: readonly string[]): M[] {
  return side.flatMap((id) => areas.find((m) => m.id === id) ?? []);
}

/** Neue Belegung der Seitenleiste speichern. Auf diesem Gerät nicht angezeigte Bereiche behalten ihren Platz. */
export function nextSide(areas: readonly { id: string }[], side: readonly string[], shown: readonly string[]): string[] {
  const kept = side.filter((id) => shown.includes(id) || !areas.some((m) => m.id === id));
  return mergeOrder([...kept, ...shown.filter((id) => !side.includes(id))], shown);
}

/** Diese Bereiche gab es schon, bevor die App sich merkte, welche beim Anpassen bekannt waren */
const FIRST_AREAS = ['shopping', 'tasks', 'calendar', 'pantry', 'notes'];

export type Side = Pick<Layout, 'side' | 'sideKnown'>;

/**
 * Belegung der Seitenleiste. Kommt mit einem Update ein Bereich dazu, steht er auch in einer schon angepassten Leiste, und zwar am Ende
 * (Wunsch vom 2026-12-24). Gespeichert wird dabei nichts. Erst wer die Leiste ändert, macht ihn „bekannt“: Herausgenommen bleibt er dann weg.
 * `modules` = alle, auch hier abgeschaltete.
 */
export function currentSide({ side, sideKnown }: Side, modules: AreaModules): string[] {
  if (side === null) return defaultSide(modules);
  return [...side, ...defaultSide(modules).filter((id) => !side.includes(id) && !(sideKnown ?? FIRST_AREAS).includes(id))];
}

/** Beim Anpassen mitspeichern. Was nur eine neuere App-Version kennt, bleibt erhalten. */
export const nowKnown = (known: readonly string[] | null, modules: AreaModules): string[] => [
  ...new Set([...(known ?? FIRST_AREAS), ...defaultSide(modules)]),
];
