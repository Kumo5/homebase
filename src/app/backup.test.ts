import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { itemId } from '@/shared/catalog/ids';
import { catalogImportRules } from '@/shared/catalog/importRules';
import { HomebaseDB } from '@/shared/db/database';
import { buildExport } from '@/shared/db/exportData';
import { softDeleteRow, updateRow } from '@/shared/db/repository';
import { applyImport, lastImport, lostPhotos, previewImport, undoImport } from '@/shared/import/apply';
import { buildBackup, photosIn, photoSize } from '@/shared/import/backup';
import { MAX_FILE_ROWS, parseExport, readBackup, type ImportFile } from '@/shared/import/file';
import { defaultSelection } from '@/shared/import/plan';
import type { ImportRules } from '@/shared/import/types';
import { openZip, writeZip } from '@/shared/lib/zip';
import type { SyncRow } from '@/shared/sync/types';
import { modules, syncTables } from './modules';

/** Sicherung mit Fotos: Export und Import zusammen, mit allen Bereichen */

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const [ME, HOME, OTHER] = [id(1), id(10), id(20)];
const OLD = '2026-05-01T10:00:00.000Z';
const NOW = new Date('2026-06-10T10:00:00.000Z');
const LATER = new Date('2026-06-10T11:00:00.000Z');
const MILK = itemId(HOME, 'milch');
const [DRINKS, FRIDGE, RECIPE, NOTE, SECRET] = [id(100), id(101), id(102), id(103), id(104)] as [string, string, string, string, string];

const webp = (mark: number) => {
  const data = new Uint8Array(40);
  data.set(new TextEncoder().encode('RIFF....WEBPVP8 '));
  data.set([800 & 255, 800 >> 8, 600 & 255, 600 >> 8, mark], 26);
  return data;
};
const path = (folder: string, n: number, home = HOME) => `${home}/${folder}/${id(900 + n)}.webp`;
const PHOTOS = {
  milk: path('einkauf', 1),
  drinks: path('einkauf', 2),
  fridge: path('vorrat', 3),
  recipe: path('rezepte', 4),
  note: path('notizen', 5),
  secret: path(`privat/${ME}`, 6),
};
const line = (p: string) => `![Foto, links, 50 Prozent](datei:${p})`;
const NOTE_TEXT = `Vorher\n${line(PHOTOS.note)}\nNachher\n${line(PHOTOS.note)}`;

const row = (rowId: string, household: string, data: Record<string, unknown>): SyncRow => ({
  id: rowId, household_id: household, created_by: ME, created_at: OLD, updated_at: OLD, deleted_at: null, server_updated_at: OLD, ...data,
});

const dbs: HomebaseDB[] = [];
let counter = 0;
afterEach(async () => {
  for (const db of dbs.splice(0)) await db.delete();
});

/** Alle Fotos liegen auf dem Gerät */
const online = { ensureLocal: vi.fn(async () => undefined) };

async function openDb({ filled = true, role = 'owner' } = {}) {
  const db = new HomebaseDB(`backup-${++counter}`, syncTables);
  db.userId = ME;
  dbs.push(db);
  const put = (table: string, r: SyncRow) => db.rows(table).put(r);
  await put('households', row(HOME, HOME, { name: 'Familie' }));
  await put('households', row(OTHER, OTHER, { name: 'Garten' }));
  await put('household_members', row(id(11), HOME, { user_id: ME, role: 'owner' }));
  await put('household_members', row(id(21), OTHER, { user_id: ME, role }));
  if (!filled) return db;
  await put('categories', row(DRINKS, HOME, { name: 'Limonade', sort_order: 20, icon: 'cup-soda', image_path: PHOTOS.drinks }));
  await put('items', row(MILK, HOME, {
    name: 'Milch', name_key: 'milch', category_id: DRINKS, default_quantity: null, default_unit: null, is_favorite: false, use_count: 1, last_used_at: null,
    sort_order: null, merged_into: null, merged_at: null, default_store_id: null, shelf_life_days: null, is_staple: null, image_path: PHOTOS.milk,
  }));
  await put('storage_locations', row(FRIDGE, HOME, { name: 'Speisekammer', sort_order: 10, icon: 'cupboard', image_path: PHOTOS.fridge, image_taken_at: OLD }));
  await put('recipes', row(RECIPE, HOME, { title: 'Milchreis', servings: 4, minutes: 30, instructions: 'Kochen.', source_url: null, tags: [], image_path: PHOTOS.recipe }));
  await put('notes', row(NOTE, HOME, { title: 'Urlaub', body_md: NOTE_TEXT, tags: [], pinned: false, visibility: 'household', moved_to_private: false }));
  await put('notes', row(SECRET, HOME, { title: 'Geschenk', body_md: line(PHOTOS.secret), tags: [], pinned: false, visibility: 'private', moved_to_private: false }));
  for (const [i, p] of Object.values(PHOTOS).entries()) await putFile(db, p, webp(i + 1));
  return db;
}

const putFile = (db: HomebaseDB, p: string, data: Uint8Array<ArrayBuffer>) =>
  db._files.put({ path: p, data: data.slice().buffer, type: 'image/webp', upload: 0, attempts: 0, next_attempt_at: 0, created_at: OLD });

const rules = async () => Object.assign({}, catalogImportRules, ...(await Promise.all(modules.map((m) => m.importRules?.())))) as ImportRules;
const setup = async (db: HomebaseDB, householdId: string) => ({ db, tables: syncTables, rules: await rules(), target: { userId: ME, householdId } });

async function backup(db: HomebaseDB, includePrivate = true) {
  const file = await buildExport(db, syncTables, HOME, ME, NOW, { includePrivate });
  const result = await buildBackup(db, online, file, 'homebase-export-2026-06-10.json', photosIn(file, await rules()));
  if (result.kind !== 'ready') throw new Error(result.kind);
  return result.blob;
}

const alive = async (db: HomebaseDB, table: string, household: string) =>
  (await db.rows(table).where('household_id').equals(household).toArray()).filter((r) => !r.deleted_at) as (SyncRow & Record<string, any>)[];
const mark = async (db: HomebaseDB, p: string) => new Uint8Array((await db._files.get(p))!.data)[30];

async function importAll(db: HomebaseDB, file: ImportFile, householdId: string, more: string[] = [], now = NOW) {
  const s = await setup(db, householdId);
  const plan = await previewImport(s, file, now, await lostPhotos(s, file, online));
  return applyImport(s, file, plan, new Set([...defaultSelection(plan), ...more]), now);
}

describe('Exportieren', () => {
  it('nimmt alle Fotos mit, private nur auf Wunsch', async () => {
    const db = await openDb();
    const all = await openZip(await backup(db));
    expect(all.map((e) => e.name).sort()).toEqual(['homebase-export-2026-06-10.json', ...Object.values(PHOTOS).map((p) => `fotos/${p}`)].sort());
    const without = await openZip(await backup(db, false));
    expect(without.map((e) => e.name)).not.toContain(`fotos/${PHOTOS.secret}`);
    expect(without).toHaveLength(6);
    const file = await buildExport(db, syncTables, HOME, ME, NOW, { includePrivate: true });
    expect(await photoSize(db, photosIn(file, await rules()))).toBe(6 * 40);
  });

  it('fehlt ein Foto, sagt es Bescheid; vorher versucht es, das Foto zu laden', async () => {
    const db = await openDb();
    await db._files.bulkDelete([PHOTOS.milk, PHOTOS.note]);
    const file = await buildExport(db, syncTables, HOME, ME, NOW);
    const paths = photosIn(file, await rules());
    expect(await buildBackup(db, online, file, 'a.json', paths)).toEqual({ kind: 'missing', count: 2 });
    const loading = { ensureLocal: vi.fn(async (p: string) => void (p === PHOTOS.milk && (await putFile(db, p, webp(1))))) };
    expect(await buildBackup(db, loading, file, 'a.json', paths)).toEqual({ kind: 'missing', count: 1 });
    expect(loading.ensureLocal).toHaveBeenCalledWith(PHOTOS.note, { retry: true });
    const partly = await buildBackup(db, online, file, 'a.json', paths, { skipMissing: true });
    expect(partly.kind === 'ready' && (await openZip(partly.blob)).length).toBe(5);
  });

  it('ohne Fotos bleibt es die bisherige JSON-Datei; zu viele Einträge fallen vorher auf', async () => {
    const db = await openDb();
    const file = await buildExport(db, syncTables, HOME, ME, NOW);
    const result = await buildBackup(db, online, file, 'a.json', []);
    expect(result.kind === 'ready' && parseExport(await result.blob.text()).householdId).toBe(HOME);
    const many = { ...file, tables: { items: Array(MAX_FILE_ROWS + 1).fill(file.tables.items![0]) } };
    expect((await buildBackup(db, online, many, 'a.json', [])).kind).toBe('rowsTooMany');
  });
});

describe('Einlesen', () => {
  it('neue Einträge kommen mit ihren Fotos, unter neuem Namen im richtigen Ordner und wartend aufs Hochladen', async () => {
    const db = await openDb();
    await importAll(db, await readBackup(await backup(db)), OTHER);
    const [milk] = await alive(db, 'items', OTHER);
    const drinks = (await alive(db, 'categories', OTHER)).find((c) => c.name === 'Limonade');
    const fridge = (await alive(db, 'storage_locations', OTHER)).find((c) => c.name === 'Speisekammer');
    const [recipe] = await alive(db, 'recipes', OTHER);
    const notes = await alive(db, 'notes', OTHER);
    const shared = notes.find((n) => n.title === 'Urlaub')!;
    const secret = notes.find((n) => n.title === 'Geschenk')!;
    const uuid = '[0-9a-f-]{36}\\.webp';
    const places = [
      [milk!.image_path, `einkauf/${uuid}`, 1],
      [drinks!.image_path, `einkauf/${uuid}`, 2],
      [fridge!.image_path, `vorrat/${uuid}`, 3],
      [recipe!.image_path, `rezepte/${uuid}`, 4],
      [/datei:([^)]+)/.exec(shared.body_md)![1], `notizen/${uuid}`, 5],
      [/datei:([^)]+)/.exec(secret.body_md)![1], `privat/${ME}/${uuid}`, 6],
    ] as [string, string, number][];
    for (const [p, pattern, content] of places) {
      expect(p).toMatch(new RegExp(`^${OTHER}/${pattern}$`));
      expect(Object.values(PHOTOS).some((old) => old.split('/').pop() === p.split('/').pop())).toBe(false);
      expect(await mark(db, p)).toBe(content);
      expect((await db._files.get(p))?.upload).toBe(1);
    }
    expect(fridge!.image_taken_at).toBe(OLD);
    // zweimal dasselbe Foto im Text bleibt eines
    expect(shared.body_md).toBe(NOTE_TEXT.replaceAll(PHOTOS.note, places[4]![0]));
    expect(await db._files.count()).toBe(12);
  });

  it('aus der JSON-Datei allein kommt alles ohne Fotos', async () => {
    const db = await openDb();
    const file = parseExport(JSON.stringify(await buildExport(db, syncTables, HOME, ME, NOW, { includePrivate: true })));
    await importAll(db, file, OTHER);
    expect((await alive(db, 'items', OTHER))[0]!.image_path).toBeNull();
    expect((await alive(db, 'notes', OTHER)).map((n) => n.body_md).sort()).toEqual(['', 'Vorher\nNachher']);
    expect(await db._files.count()).toBe(6);
  });

  it('neu gepackt, mit Ordner und Begleitdateien; Kaputtes und Fremdes bleibt draußen', async () => {
    const db = await openDb();
    const entries = await openZip(await backup(db));
    const files = await Promise.all(entries.map(async (e) => ({ name: `Sicherung/${e.name}`, data: await e.read(1e6) })));
    files.find((f) => f.name.endsWith(PHOTOS.milk))!.data = new TextEncoder().encode('<script>alert(1)</script>, kein Foto');
    files.push({ name: '__MACOSX/Sicherung/._homebase-export-2026-06-10.json', data: new Uint8Array(3) });
    const file = await readBackup(writeZip(files));
    expect(file.photos.size).toBe(5);
    expect(file.brokenPhotos).toBe(1);
    await importAll(db, file, OTHER);
    expect((await alive(db, 'items', OTHER))[0]!.image_path).toBeNull();
  });

  it('liegt alles in einem Ordner, der selbst „fotos“ heißt, bleiben die Fotos dabei', async () => {
    const entries = await openZip(await backup(await openDb()));
    const file = await readBackup(writeZip(await Promise.all(entries.map(async (e) => ({ name: `fotos/${e.name}`, data: await e.read(1e6) })))));
    expect([...file.photos.keys()].sort()).toEqual(Object.values(PHOTOS).sort());
    expect(file.brokenPhotos).toBe(0);
  });

  it('Aufnahmen und Farben kommen mit, eine falsche Datei unter dem Namen einer Aufnahme nicht', async () => {
    const db = await openDb();
    const sound = path(`privat/${ME}`, 7).replace('.webp', '.m4a');
    const fake = path('notizen', 8).replace('.webp', '.webm');
    const m4a = new Uint8Array(40);
    m4a.set(new TextEncoder().encode('....ftypmp42'));
    m4a[30] = 77;
    await db._files.put({ path: sound, data: m4a.slice().buffer, type: 'audio/mp4', upload: 0, attempts: 0, next_attempt_at: 0, created_at: OLD });
    await putFile(db, fake, webp(9));
    await updateRow(db, 'notes', SECRET, { body_md: `![Aufnahme, 12 Sekunden](datei:${sound})`, color: '#12ab34' }, NOW);
    await updateRow(db, 'notes', NOTE, { body_md: `Text\n\n![Aufnahme, 3 Sekunden](datei:${fake})`, color: 'rot' }, NOW);
    await importAll(db, await readBackup(await backup(db)), OTHER);
    const secret = (await alive(db, 'notes', OTHER)).find((n) => n.title === 'Geschenk')!;
    expect(secret).toMatchObject({ visibility: 'private', color: '#12ab34' });
    const copy = /\(datei:(.*)\)/.exec(secret.body_md)![1]!;
    expect(copy).toMatch(new RegExp(`^${OTHER}/privat/${ME}/.*\\.m4a$`));
    expect(await db._files.get(copy)).toMatchObject({ type: 'audio/mp4', upload: 1 });
    expect(await mark(db, copy)).toBe(77);
    expect((await alive(db, 'notes', OTHER)).find((n) => n.title === 'Urlaub')).toMatchObject({ body_md: expect.stringMatching(/^Text\s*$/), color: 'rot' });
  });

  it('ein Aufnahmedatum, das der Server ablehnt, kommt nicht mit', async () => {
    const db = await openDb();
    await updateRow(db, 'storage_locations', FRIDGE, { image_taken_at: '1980-01-01T00:00:00.000Z' }, NOW);
    await importAll(db, await readBackup(await backup(db)), OTHER);
    const fridge = (await alive(db, 'storage_locations', OTHER)).find((r) => r.name === 'Speisekammer')!;
    expect(fridge.image_path).toBeTruthy();
    expect(fridge.image_taken_at).toBeNull();
  });

  it('unlesbare ZIP-Dateien melden sich verständlich', async () => {
    const db = await openDb();
    const good = await backup(db);
    await expect(readBackup(good.slice(0, 500))).rejects.toThrow('import.error.format');
    await expect(readBackup(writeZip([{ name: 'a.txt', data: new Uint8Array(1) }]))).rejects.toThrow('import.error.format');
    await expect(readBackup(writeZip([{ name: 'a.json', data: new Uint8Array(1) }, { name: 'b.json', data: new Uint8Array(1) }]))).rejects.toThrow('import.error.format');
  });

  it('wer nur Gast ist, bekommt auch keine Fotos aufs Gerät', async () => {
    const db = await openDb({ role: 'guest' });
    await expect(importAll(db, await readBackup(await backup(db)), OTHER)).rejects.toThrow('guest.readOnly');
    expect(await db._files.count()).toBe(6);
  });

  it('ein wiederhergestellter Artikel behält sein eigenes Foto', async () => {
    const db = await openDb();
    const file = await readBackup(await backup(db));
    await updateRow(db, 'items', MILK, { image_path: path('einkauf', 50) }, NOW);
    await softDeleteRow(db, 'items', MILK, NOW);
    await importAll(db, file, HOME, [`items:${MILK}`], LATER);
    expect(await db.rows('items').get(MILK)).toMatchObject({ deleted_at: null, image_path: path('einkauf', 50) });
    expect(await db._files.count()).toBe(6);
  });
});

describe('Fehlende Fotos ergänzen', () => {
  it('nie angehakt; ergänzt nur das Foto und lässt sonst alles, wie es ist', async () => {
    const db = await openDb();
    const file = await readBackup(await backup(db));
    await updateRow(db, 'items', MILK, { image_path: null, is_favorite: true }, NOW);
    await updateRow(db, 'notes', NOTE, { body_md: 'ohne Foto' }, NOW);
    const before = await db.rows('items').get(MILK);
    const s = await setup(db, HOME);
    const plan = await previewImport(s, file, LATER);
    expect([...plan.gaps.values()].map((g) => [g.table, g.title, g.lost])).toEqual([['items', 'Milch', false]]);
    expect(defaultSelection(plan).size).toBe(0);
    await expect(applyImport(s, file, plan, new Set(), LATER)).rejects.toThrow('import.error.changed');
    const receipt = await applyImport(s, file, plan, new Set([...plan.gaps.keys()]), LATER);
    expect(receipt).toMatchObject({ count: 0, gaps: 1 });
    const after = (await db.rows('items').get(MILK))!;
    expect({ ...after, updated_at: before!.updated_at, image_path: null }).toEqual(before);
    expect(await mark(db, String(after.image_path))).toBe(1);
    expect(after.image_path).not.toBe(PHOTOS.milk);
    expect(await db._outbox.filter((e) => e.row_id === MILK).count()).toBe(1);
  });

  it('geht auch bei Vorlagen, die ein frischer Haushalt noch nicht hat', async () => {
    const db = await openDb();
    await updateRow(db, 'storage_locations', FRIDGE, { name: 'Kühlschrank' }, NOW);
    const file = await readBackup(await backup(db));
    const s = await setup(db, OTHER);
    const plan = await previewImport(s, file, LATER);
    const gap = [...plan.gaps.values()].find((g) => g.title === 'Kühlschrank')!;
    await applyImport(s, file, plan, new Set([gap.key]), LATER);
    const locations = await alive(db, 'storage_locations', OTHER);
    expect(locations).toHaveLength(4);
    expect(await mark(db, locations.find((l) => l.name === 'Kühlschrank')!.image_path)).toBe(3);
    await undoImport(db, syncTables, new Date('2026-06-10T12:00:00.000Z'));
    expect((await alive(db, 'storage_locations', OTHER)).map((l) => l.image_path ?? null)).toEqual([null, null, null, null]);
  });

  it('hat der Eintrag inzwischen ein Foto, wird nichts gespeichert', async () => {
    const db = await openDb();
    const file = await readBackup(await backup(db));
    await updateRow(db, 'items', MILK, { image_path: null }, NOW);
    const s = await setup(db, HOME);
    const plan = await previewImport(s, file, LATER);
    await updateRow(db, 'items', MILK, { image_path: path('einkauf', 51) }, LATER);
    await expect(applyImport(s, file, plan, new Set(plan.gaps.keys()), LATER)).rejects.toThrow('import.error.changed');
    expect((await db.rows('items').get(MILK))?.image_path).toBe(path('einkauf', 51));
  });

  it('verlorene Datei kommt unter demselben Namen zurück, der Eintrag ändert sich nicht, auch bei Notizen', async () => {
    const db = await openDb();
    const file = await readBackup(await backup(db));
    await db._files.bulkDelete([PHOTOS.note, PHOTOS.recipe]);
    const s = await setup(db, HOME);
    const lost = await lostPhotos(s, file, online);
    expect(lost).toEqual(new Set([PHOTOS.note, PHOTOS.recipe]));
    const plan = await previewImport(s, file, NOW, lost);
    expect([...plan.gaps.values()].every((g) => g.lost)).toBe(true);
    const before = await db.rows('notes').get(NOTE);
    await applyImport(s, file, plan, new Set(plan.gaps.keys()), NOW);
    expect(await db.rows('notes').get(NOTE)).toEqual(before);
    expect(await db._files.get(PHOTOS.note)).toMatchObject({ upload: 1 });
    expect(await db._outbox.count()).toBe(0);
    // nichts zum Zurücknehmen
    expect(await lastImport(db)).toBeNull();
  });
});

describe('Zurücknehmen', () => {
  it('leert den Verweis und merkt die Fotos zum Löschen vor', async () => {
    const db = await openDb();
    await importAll(db, await readBackup(await backup(db)), OTHER);
    const [milk] = await alive(db, 'items', OTHER);
    const added = (await db._files.toArray()).map((f) => f.path).filter((p) => p.startsWith(OTHER));
    await undoImport(db, syncTables, LATER);
    expect(await db.rows('items').get(milk!.id)).toMatchObject({ deleted_at: LATER.toISOString(), image_path: null });
    expect((await db._file_deletes.toArray()).map((d) => d.path).sort()).toEqual(added.sort());
    expect(added).toHaveLength(6);
    expect((await db.rows('items').get(MILK))?.image_path).toBe(PHOTOS.milk);
  });

  it('Wiederhergestelltes aus der Zeit vor den Fotos hält die Datei danach nicht fest', async () => {
    const db = await openDb();
    const file = await readBackup(await backup(db));
    const { image_path: _gone, ...old } = (await db.rows('items').get(MILK))!;
    await db.rows('items').put({ ...old, deleted_at: OLD } as SyncRow);
    await importAll(db, file, HOME, [`items:${MILK}`], LATER);
    const added = (await db.rows('items').get(MILK))!.image_path as string;
    expect(added).toBeTruthy();
    await undoImport(db, syncTables, new Date('2026-06-10T12:00:00.000Z'));
    expect(await db.rows('items').get(MILK)).toMatchObject({ deleted_at: OLD, image_path: null });
    expect((await db._file_deletes.toArray()).map((d) => d.path)).toEqual([added]);
  });

  it('ein geänderter Eintrag behält sein Foto', async () => {
    const db = await openDb();
    await importAll(db, await readBackup(await backup(db)), OTHER);
    const [recipe] = await alive(db, 'recipes', OTHER);
    await updateRow(db, 'recipes', recipe!.id, { title: 'Grießbrei' }, LATER);
    await undoImport(db, syncTables, new Date('2026-06-10T12:00:00.000Z'));
    expect(await db.rows('recipes').get(recipe!.id)).toMatchObject({ deleted_at: null, image_path: recipe!.image_path });
    expect(await db._file_deletes.get(recipe!.image_path)).toBeUndefined();
  });

  it('ergänzte Fotos gehen nur wieder weg, wenn der Eintrag gleich geblieben ist', async () => {
    const db = await openDb();
    const file = await readBackup(await backup(db));
    await updateRow(db, 'items', MILK, { image_path: null }, NOW);
    await updateRow(db, 'storage_locations', FRIDGE, { image_path: null, image_taken_at: null }, NOW);
    await importAll(db, file, HOME, [`photo:items:${MILK}`, `photo:storage_locations:${FRIDGE}`], LATER);
    const fridge = await db.rows('storage_locations').get(FRIDGE);
    expect(fridge?.image_taken_at).toBe(OLD);
    await updateRow(db, 'items', MILK, { is_favorite: true }, new Date('2026-06-10T11:30:00.000Z'));
    const milk = await db.rows('items').get(MILK);
    expect(await undoImport(db, syncTables, new Date('2026-06-10T12:00:00.000Z'))).toEqual({ removed: 0, kept: 0, photosRemoved: 1, photosKept: 1 });
    expect(await db.rows('items').get(MILK)).toEqual(milk);
    expect(await db.rows('storage_locations').get(FRIDGE)).toMatchObject({ deleted_at: null, image_path: null, image_taken_at: null });
    expect((await db._file_deletes.toArray()).map((d) => d.path)).toEqual([fridge?.image_path]);
  });
});
