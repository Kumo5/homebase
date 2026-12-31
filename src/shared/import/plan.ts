import { v5 } from 'uuid';
import type { HomebaseDB } from '@/shared/db/database';
import { HOMEBASE_ID_NAMESPACE } from '@/shared/household/ids';
import type { SyncRow, SyncTableConfig } from '@/shared/sync/types';
import { t } from '@/shared/i18n';
import type { PreparedFile } from '@/shared/files/types';
import type { ImportFile } from './file';
import { uuid } from './read';
import { Blocked, type BlockReason, type FileRow, type ImportRule, type ImportRules, type ReadContext } from './types';

/**
 * Plan eines Imports: Was ist neu, was gibt es schon, was geht nicht? Rechnet nur, schreibt nichts.
 *
 * Eigene IDs: Jede neue Zeile bekommt eine ID aus Ziel-Haushalt + ID in der Datei. Dieselbe Datei noch einmal ergibt
 * dieselben IDs, also „schon da“ statt Doppeltem, und nie die ID einer fremden Zeile. Bei Privatem gehört das Konto dazu.
 */

export type ImportState =
  | 'new'
  /** hier schon einmal gelöscht */
  | 'deleted'
  /** vermutlich doppelt */
  | 'alike'
  /** schon da, bleibt unverändert */
  | 'there'
  | 'blocked';

export type ImportUnit = {
  /** `<tabelle>:<id in der Datei>` */
  key: string;
  table: string;
  file: FileRow;
  content: Record<string, unknown>;
  title: string;
  state: ImportState;
  reason?: BlockReason;
  /** ID im Ziel: vorhandene Zeile (`there`) oder die neue */
  targetId: string;
  /** Gelöschte Zeile mit fester ID, die wiederhergestellt würde */
  dead?: SyncRow;
  /** kommt mit dieser Zeile, wird nicht einzeln gewählt */
  parent?: string;
  /** in der Datei schon gelöscht, dort aber noch benutzt: kommt nur mit, wenn etwas darauf zeigt */
  onlyIfNeeded?: boolean;
  private: boolean;
  /** so viele Fotos dazu stecken in der Datei */
  photos: number;
};

/** Fehlendes Foto eines vorhandenen Eintrags, das in der Datei steckt */
export type PhotoGap = {
  /** `photo:…`, steht in derselben Auswahl wie die Einträge */
  key: string;
  table: string;
  id: string;
  title: string;
  /** true: Der Eintrag nennt genau dieses Foto, aber die Datei ist verloren. false: Der Eintrag hat kein Foto */
  lost: boolean;
  /** Pfad in der Datei */
  path: string;
  private: boolean;
};

export type ImportPlan = {
  householdId: string;
  units: ReadonlyMap<string, ImportUnit>;
  /** Zweimal derselbe Name in der Datei: Die zweite Zeile ist die erste (Schlüssel → Schlüssel) */
  twins: ReadonlyMap<string, string>;
  /** Zeilen je Tabelle im Ziel, auch Gelöschte */
  current: ReadonlyMap<string, ReadonlyMap<string, SyncRow>>;
  /** Vorlagen, die im Ziel noch fehlen */
  seeds: ReadonlyMap<string, SyncRow[]>;
  gaps: ReadonlyMap<string, PhotoGap>;
  photos: ImportFile['photos'];
  read: ReadContext;
};

export type Target = { userId: string; householdId: string };

export async function loadCurrent(db: HomebaseDB, tables: readonly SyncTableConfig[], householdId: string) {
  const result = new Map<string, Map<string, SyncRow>>();
  for (const cfg of tables) {
    if (cfg.scope !== 'household' && cfg.name !== 'household_members') continue;
    const rows = await db.rows(cfg.name).where('household_id').equals(householdId).toArray();
    result.set(cfg.name, new Map(rows.map((r) => [r.id, r])));
  }
  return result;
}

/** 1., 2., 3. … ID für dieselbe Zeile: Die nächste gilt erst, wenn die vorige hier gelöscht wurde */
function derivedId(target: Target, fileId: string, isPrivate: boolean, round: number): string {
  const owner = isPrivate ? `:${target.userId.toLowerCase()}` : '';
  return v5(`${target.householdId.toLowerCase()}:import:${fileId}${owner}:${round}`, HOMEBASE_ID_NAMESPACE);
}

function readContext(file: ImportFile, members: Iterable<SyncRow>, target: Target, now: Date): ReadContext {
  const active = [...members].filter((m) => !m.deleted_at && m.role !== 'guest' && m.user_id);
  const index = new Map<string, Map<string, FileRow>>();
  const people = new Map((file.tables.get('household_members') ?? []).map((m) => [m.id, uuid(m.user_id)]));
  return {
    fileHousehold: file.householdId,
    householdId: target.householdId,
    userId: target.userId,
    now,
    rows: (table) => file.tables.get(table) ?? [],
    find(table, id) {
      let rows = index.get(table);
      if (!rows) index.set(table, (rows = new Map((file.tables.get(table) ?? []).map((r) => [r.id, r]))));
      return rows.get(uuid(id) ?? '');
    },
    member(value) {
      const id = uuid(value);
      if (!id) return null;
      const person = people.get(id);
      return active.find((m) => (person ? m.user_id === person : m.id === id))?.id ?? null;
    },
  };
}

export function planImport(
  file: ImportFile,
  tables: readonly SyncTableConfig[],
  rules: ImportRules,
  current: ReadonlyMap<string, ReadonlyMap<string, SyncRow>>,
  target: Target,
  now: Date,
  /** Fotos vorhandener Einträge, die es weder hier noch auf dem Server gibt (`lostPhotos`) */
  lost: ReadonlySet<string> = new Set(),
): ImportPlan {
  const read = readContext(file, current.get('household_members')?.values() ?? [], target, now);
  const same = file.householdId === target.householdId.toLowerCase();
  const units = new Map<string, ImportUnit>();
  const twins = new Map<string, string>();
  const seeds = new Map<string, SyncRow[]>();
  const names = new Map<string, string>();
  const nameOf = (table: string, id: unknown) => names.get(`${table}:${uuid(id)}`) ?? '';

  for (const cfg of tables) {
    const rule = rules[cfg.name];
    if (!rule) continue;
    const existing = current.get(cfg.name) ?? new Map<string, SyncRow>();
    const missing = existing.size === 0 && rule.seed ? rule.seed(target, now) : [];
    if (missing.length) seeds.set(cfg.name, missing);
    const live = [...existing.values(), ...missing].filter((r) => !r.deleted_at);
    const byKey = new Map(rule.sameName ? live.map((r) => [rule.sameName!(r), r.id]) : []);
    const inFile = new Map<string, string>();
    const likes = new Set(rule.alike ? live.map((r) => rule.alike!(r)) : []);

    for (const row of file.tables.get(cfg.name) ?? []) {
      if (rule.skip?.(row, read)) continue;
      const unit = planRow(row, cfg, rule);
      if (unit) units.set(unit.key, unit);
    }

    function planRow(row: FileRow, table: SyncTableConfig, r: ImportRule): ImportUnit | null {
      const key = `${table.name}:${row.id}`;
      const unit: ImportUnit = {
        key,
        table: table.name,
        file: row,
        content: {},
        title: '',
        state: 'blocked',
        reason: 'broken',
        targetId: '',
        private: row.visibility === 'private',
        photos: 0,
      };
      if (row.deleted_at) unit.onlyIfNeeded = true;
      // Teile (einzelne Tage einer Serie) nur zusammen mit einer neuen Elternzeile; geht die selbst nicht, steht sie schon da
      if (r.onlyWithParent) {
        const whole = lookUp({ units, twins }, table, { ...unit, content: row }, r.follows!);
        if (!whole || whole.state === 'there' || whole.state === 'blocked') return null;
        unit.title = t('import.partOf', { name: whole.title });
      }

      // Umbenannte Artikel: In der Datei gilt der, der noch da ist
      const mergedInto = uuid(row.merged_into);
      const heir = row.deleted_at && mergedInto ? read.find(table.name, mergedInto) : undefined;
      if (heir && !heir.deleted_at) unit.file = heir;
      unit.photos = r.photos?.paths(unit.file).filter((path) => file.photos.has(path)).length ?? 0;
      try {
        unit.content = r.read(unit.file, read);
      } catch (error) {
        if (!(error instanceof Blocked)) throw error;
        unit.reason = error.reason;
        const raw = row.title ?? row.name;
        unit.title ||= (typeof raw === 'string' && raw) || nameOf('items', row.item_id);
        // Was es hier schon gibt, ist „schon da“, auch wenn es sich nicht noch einmal übernehmen ließe
        const mine = same ? existing.get(row.id) : undefined;
        return mine && !mine.deleted_at ? { ...unit, state: 'there', reason: undefined, targetId: mine.id } : unit;
      }
      unit.title ||= r.title?.(unit.content, nameOf) ?? String(unit.content.title ?? unit.content.name ?? '');
      names.set(key, unit.title);
      if (!table.schema.safeParse(fullRow(unit.content, row.id, target, now)).success) return unit;
      unit.reason = undefined;

      const parentOf = (column: string) => lookUp({ units, twins }, table, unit, column);
      const needed = r.needs ? parentOf(r.needs) : undefined;
      if (r.needs && (!needed || needed.state === 'blocked')) return { ...unit, reason: 'broken' };
      const parent = r.follows ? parentOf(r.follows) : undefined;
      if (r.follows) {
        if (!parent || parent.state === 'blocked') return { ...unit, reason: parent?.reason ?? 'broken' };
        if (parent.state !== 'there') unit.parent = parent.key;
      }
      // Wer eine Liste löscht, lässt ihre Einträge ungelöscht zurück. An einer gelöschten Liste sieht sie niemand mehr:
      // Sie zählen dann nicht als „schon da“, sonst käme die Liste leer zurück
      const stranded = (found: SyncRow) =>
        Boolean(r.follows && current.get(table.references?.[r.follows] ?? '')?.get(String(found[r.follows]))?.deleted_at);

      const refs = { ...unit.content };
      for (const column of Object.keys(table.references ?? {})) {
        if (table.references![column] !== 'household_members') refs[column] = parentOf(column)?.targetId ?? null;
      }

      const settle = (state: ImportState, targetId: string, extra: Partial<ImportUnit> = {}): ImportUnit => ({ ...unit, state, targetId, ...extra });

      if (r.fixedId) {
        let id = r.fixedId(refs, target.householdId);
        // Hier umbenannt (umgezogen): Es gilt der Artikel mit dem neuen Namen, wie überall in der App
        for (let i = 0; i < 20; i++) {
          const next = existing.get(id)?.merged_into;
          if (typeof next !== 'string' || !existing.has(next)) break;
          id = next;
        }
        const found = existing.get(id);
        if (!found) return settle('new', id);
        return found.deleted_at ? settle('deleted', id, { dead: found }) : settle('there', id);
      }

      const fixed = r.fixedRow?.(read.fileHousehold) === row.id ? r.fixedRow!(target.householdId) : null;
      if (fixed && live.some((x) => x.id === fixed)) return settle('there', fixed);

      let deleted = false;
      if (same) {
        const mine = existing.get(row.id);
        if (mine && !mine.deleted_at && !stranded(mine)) return settle('there', mine.id);
        if (mine?.moved_to_private) return { ...unit, reason: 'moved' };
        deleted = Boolean(mine?.deleted_at);
      }
      let targetId = '';
      for (let round = 0; !targetId; round++) {
        const id = derivedId(target, row.id, unit.private, round);
        const found = existing.get(id);
        if (!found) targetId = id;
        else if (!found.deleted_at) {
          if (!stranded(found)) return settle('there', id);
        } else if (found.moved_to_private) return { ...unit, reason: 'moved' };
        else deleted = true;
      }
      if (r.sameName) {
        const name = r.sameName(unit.content);
        const taken = byKey.get(name);
        if (taken) return settle('there', taken);
        const twin = inFile.get(name);
        if (twin) {
          twins.set(key, twin);
          return null;
        }
        if (!unit.onlyIfNeeded) inFile.set(name, key);
      }
      if (deleted) return settle('deleted', targetId);
      const like = unit.parent ? null : r.alike?.(refs);
      return settle(like && likes.has(like) ? 'alike' : 'new', targetId);
    }
  }
  const gaps = findGaps({ units, current, seeds, photos: file.photos }, tables, rules, lost);
  return { householdId: target.householdId, units, twins, current, seeds, gaps, photos: file.photos, read };
}

/** Vorhandene Zeile oder Vorlage, die beim Import mit angelegt wird („Kühlschrank“ in einem frischen Haushalt) */
const rowHere = (plan: Pick<ImportPlan, 'current' | 'seeds'>, table: string, id: string): SyncRow | undefined =>
  plan.current.get(table)?.get(id) ?? plan.seeds.get(table)?.find((r) => r.id === id);

function findGaps(
  plan: Pick<ImportPlan, 'units' | 'current' | 'seeds' | 'photos'>,
  tables: readonly SyncTableConfig[],
  rules: ImportRules,
  lost: ReadonlySet<string>,
): Map<string, PhotoGap> {
  const { units, current, photos } = plan;
  const gaps = new Map<string, PhotoGap>();
  if (!photos.size) return gaps;
  const add = (gap: Omit<PhotoGap, 'key'>) => {
    const key = `photo:${gap.lost ? gap.path : `${gap.table}:${gap.id}`}`;
    if (!gaps.has(key)) gaps.set(key, { key, ...gap });
  };
  const titleOf = (row: SyncRow) => String(row.title ?? row.name ?? '');
  for (const { name: table } of tables) {
    const rule = rules[table]?.photos;
    if (!rule) continue;
    for (const u of units.values()) {
      const row = u.table === table && u.state === 'there' && rule.fillsGaps ? rowHere(plan, table, u.targetId) : undefined;
      const path = row && !row.deleted_at && !rule.paths(row).length ? rule.paths(u.file).find((p) => photos.has(p)) : undefined;
      if (row && path) add({ table, id: row.id, title: titleOf(row), lost: false, path, private: false });
    }
    for (const row of current.get(table)?.values() ?? []) {
      if (row.deleted_at) continue;
      for (const path of rule.paths(row)) {
        if (lost.has(path) && photos.has(path)) add({ table, id: row.id, title: titleOf(row), lost: true, path, private: row.visibility === 'private' });
      }
    }
  }
  return gaps;
}

function lookUp(plan: Pick<ImportPlan, 'units' | 'twins'>, table: SyncTableConfig, unit: ImportUnit, column: string): ImportUnit | undefined {
  const key = `${table.references?.[column]}:${uuid(unit.content[column])}`;
  return plan.units.get(plan.twins.get(key) ?? key);
}

export function fullRow(content: Record<string, unknown>, id: string, target: Target, now: Date): SyncRow {
  const ts = now.toISOString();
  return {
    ...content,
    id,
    household_id: target.householdId,
    created_by: target.userId,
    created_at: ts,
    updated_at: ts,
    deleted_at: null,
    server_updated_at: ts,
  };
}

/** Kann man das einzeln an- und abwählen? */
export const isChoice = (unit: ImportUnit): boolean =>
  !unit.parent && !unit.onlyIfNeeded && (unit.state === 'new' || unit.state === 'deleted' || unit.state === 'alike');

/** Vorauswahl: alles Neue. Gelöschtes und vermutlich Doppeltes nicht (Entscheidungen B und C, 2026-12-24). */
export const defaultSelection = (plan: ImportPlan): Set<string> =>
  new Set([...plan.units.values()].filter((u) => isChoice(u) && u.state === 'new').map((u) => u.key));

export type NewPhoto = { table: string; id: string; path: string; image: PreparedFile };

/** Jedes Foto bekommt einen neuen Namen, wie ein frisch aufgenommenes. Steht es zweimal in derselben Zeile, bleibt es eines. */
function renamePhotos(photos: ImportFile['photos'], place: (name: string) => string) {
  const renamed = new Map<string, { path: string; image: PreparedFile }>();
  const next = (path: unknown): string | null => {
    const image = typeof path === 'string' ? photos.get(path) : undefined;
    if (!image) return null;
    let entry = renamed.get(path as string);
    if (!entry) renamed.set(path as string, (entry = { path: place(`${crypto.randomUUID()}.${image.ext}`), image }));
    return entry.path;
  };
  return { renamed, next };
}

export type ImportRows = {
  /** neue Zeilen je Tabelle, in Upload-Reihenfolge */
  added: { table: string; rows: SyncRow[] }[];
  /** gelöschte Zeilen mit fester ID, die ausdrücklich wieder gewünscht sind */
  revived: { table: string; before: SyncRow; row: SyncRow }[];
  /** Fotos der neuen Zeilen unter ihrem neuen Namen */
  photos: NewPhoto[];
  /** so viele Einträge sieht man danach mehr (ohne Vorlagen und ohne Teile eines Termins) */
  count: number;
  privateCount: number;
};

/** Nach einer neuen Prüfung: Was man selbst an- oder abgewählt hat, bleibt so; nur Neues bekommt die Vorauswahl */
export function keepSelection(before: ImportPlan, selection: ReadonlySet<string>, plan: ImportPlan): Set<string> {
  const preset = defaultSelection(plan);
  const result = new Set<string>();
  for (const u of plan.units.values()) {
    if (!isChoice(u)) continue;
    const old = before.units.get(u.key);
    if (old && isChoice(old) && old.state === u.state ? selection.has(u.key) : preset.has(u.key)) result.add(u.key);
  }
  for (const key of plan.gaps.keys()) if (selection.has(key)) result.add(key);
  return result;
}

/** Fertige Zeilen für die Auswahl */
export function buildRows(
  plan: ImportPlan,
  tables: readonly SyncTableConfig[],
  rules: ImportRules,
  selection: ReadonlySet<string>,
  target: Target,
  now: Date,
): ImportRows {
  const { units, current, seeds, read, photos } = plan;
  const chosen = new Set([...units.values()].filter((u) => isChoice(u) && selection.has(u.key)).map((u) => u.key));
  for (const u of units.values()) if (u.parent && u.state !== 'blocked' && u.state !== 'there' && chosen.has(u.parent)) chosen.add(u.key);
  const parentUnit = (cfg: SyncTableConfig, u: ImportUnit, column: string) => lookUp(plan, cfg, u, column);
  // Was unbedingt gebraucht wird (Artikel), kommt mit. Vergessene Artikel bleiben vergessen, der Eintrag kennt sie trotzdem
  for (const cfg of tables) {
    const needs = rules[cfg.name]?.needs;
    if (!needs) continue;
    for (const u of units.values()) {
      const needed = u.table === cfg.name && chosen.has(u.key) ? parentUnit(cfg, u, needs) : undefined;
      if (needed?.state === 'new') chosen.add(needed.key);
    }
  }

  const result: ImportRows = { added: [], revived: [], photos: [], count: 0, privateCount: 0 };
  const seedIds = new Map([...seeds].flatMap(([table, rows]) => rows.map((r) => [r.id, table] as const)));
  const wantedSeeds = new Set<string>();
  for (const gap of plan.gaps.values()) if (selection.has(gap.key) && seedIds.has(gap.id)) wantedSeeds.add(gap.table);
  const exists = (table: string, id: string) => {
    const row = current.get(table)?.get(id) ?? seeds.get(table)?.find((r) => r.id === id);
    return Boolean(row && !row.deleted_at);
  };
  /** neue IDs, damit zwei Zeilen der Datei nicht zu derselben werden */
  const taken = new Set<string>();
  for (const cfg of tables) {
    const rule = rules[cfg.name];
    if (!rule) continue;
    const live = [...(current.get(cfg.name)?.values() ?? []), ...(seeds.get(cfg.name) ?? [])].filter((r) => !r.deleted_at);
    const rows: SyncRow[] = [];
    for (const u of units.values()) {
      if (u.table !== cfg.name || !chosen.has(u.key) || taken.has(u.targetId)) continue;
      taken.add(u.targetId);
      let content = { ...u.content };
      const fresh = new Set<string>();
      for (const [column, parentTable] of Object.entries(cfg.references ?? {})) {
        if (parentTable === 'household_members') continue;
        const parent = parentUnit(cfg, u, column);
        const usable = parent && (parent.state === 'there' || chosen.has(parent.key) || (column === rule.needs && parent.dead));
        content[column] = usable ? parent.targetId : null;
        if (parent && (chosen.has(parent.key) || seedIds.has(parent.targetId))) fresh.add(column);
      }
      content = rule.place?.(content, { live, file: u.file, read, isNew: (column) => fresh.has(column), exists }) ?? content;
      for (const column of Object.keys(cfg.references ?? {})) {
        const seeded = seedIds.get(String(content[column]));
        if (seeded) wantedSeeds.add(seeded);
      }
      // Ein wiederhergestellter Eintrag behält sein eigenes Foto
      let withPhotos: Record<string, unknown> = {};
      if (rule.photos && u.photos && !(u.dead && rule.photos.paths(u.dead).length)) {
        const { renamed, next } = renamePhotos(photos, (name) => rule.photos!.place(name, content, target));
        const fields = rule.photos.fields(u.file, next, read);
        // Passt der Text mit den neuen Pfaden nicht mehr in die Zeile, kommt sie ohne Fotos
        if (cfg.schema.safeParse(fullRow({ ...content, ...fields }, u.targetId, target, now)).success) {
          withPhotos = fields;
          for (const photo of renamed.values()) result.photos.push({ table: cfg.name, id: u.targetId, ...photo });
        }
      }
      const { server_updated_at: _server, ...row } = fullRow({ ...content, ...withPhotos }, u.targetId, target, now);
      if (u.dead) {
        const back: SyncRow = { ...u.dead, ...(rule.revive?.(content) ?? {}), ...withPhotos, deleted_at: null };
        // Zeigt es auf inzwischen Gelöschtes (Geschäft, Kategorie), gilt der Verweis aus der Datei
        for (const [column, parentTable] of Object.entries(cfg.references ?? {})) {
          if (column === rule.needs || parentTable === 'household_members' || back[column] == null) continue;
          if (!exists(parentTable, String(back[column]))) back[column] = content[column];
        }
        result.revived.push({ table: cfg.name, before: u.dead, row: back });
      }
      else rows.push(row as SyncRow);
      live.push(row as SyncRow);
      if (!rule.onlyWithParent) {
        result.count++;
        if (u.private) result.privateCount++;
      }
    }
    if (rows.length) {
      result.added.push({ table: cfg.name, rows });
      if (seeds.has(cfg.name)) wantedSeeds.add(cfg.name);
    }
  }
  for (const table of wantedSeeds) {
    const rows = seeds.get(table)!;
    const own = result.added.find((a) => a.table === table);
    if (own) own.rows.unshift(...rows);
    else result.added.push({ table, rows: [...rows] });
  }
  const order = tables.map((cfg) => cfg.name);
  result.added.sort((a, b) => order.indexOf(a.table) - order.indexOf(b.table));
  return result;
}

export type FilledGaps = {
  /** Vorhandene Zeilen, die ein Foto bekommen */
  changed: { table: string; before: SyncRow; row: SyncRow; path: string }[];
  files: { path: string; image: PreparedFile }[];
};

/** Angekreuzte Fotos für vorhandene Einträge. Außer dem Foto ändert sich an ihnen nichts. */
export function fillGaps(plan: ImportPlan, rules: ImportRules, selection: ReadonlySet<string>, target: Target): FilledGaps {
  const result: FilledGaps = { changed: [], files: [] };
  for (const gap of plan.gaps.values()) {
    if (!selection.has(gap.key)) continue;
    const image = plan.photos.get(gap.path)!;
    if (gap.lost) {
      result.files.push({ path: gap.path, image });
      continue;
    }
    const rule = rules[gap.table]!.photos!;
    const before = rowHere(plan, gap.table, gap.id)!;
    const unit = [...plan.units.values()].find((u) => u.table === gap.table && u.targetId === gap.id && rule.paths(u.file).includes(gap.path))!;
    const { renamed, next } = renamePhotos(plan.photos, (name) => rule.place(name, before, target));
    const row: SyncRow = { ...before, ...rule.fields(unit.file, next, plan.read) };
    for (const photo of renamed.values()) {
      result.files.push(photo);
      result.changed.push({ table: gap.table, before, row, path: photo.path });
    }
  }
  return result;
}
