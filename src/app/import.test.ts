import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { itemId, presetCategoryId } from '@/shared/catalog/ids';
import { catalogImportRules } from '@/shared/catalog/importRules';
import { nameKey } from '@/shared/catalog/names';
import { HomebaseDB } from '@/shared/db/database';
import { buildExport } from '@/shared/db/exportData';
import { putRow, softDeleteRow, updateRow } from '@/shared/db/repository';
import { applyImport, lastImport, previewImport, undoImport } from '@/shared/import/apply';
import { parseExport } from '@/shared/import/file';
import { buildRows, defaultSelection, keepSelection, type ImportPlan } from '@/shared/import/plan';
import type { ImportRules } from '@/shared/import/types';
import type { SyncRow } from '@/shared/sync/types';
import { changeId } from '@/modules/calendar/data/occurrences';
import { minimumId } from '@/modules/pantry/data/minimums';
import { normalPriorityId, presetPriorityId } from '@/modules/shopping/data/priorities';
import { completionId } from '@/modules/tasks/data/due';
import { modules, syncTables } from './modules';

/** Der Import liegt über allen Modulen, deshalb steht sein Test hier, wo alle Tabellen bekannt sind */

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const [ME, KIM, HOME, OTHER] = [id(1), id(2), id(10), id(20)];
const [ME_HOME, KIM_HOME, ME_OTHER] = [id(11), id(12), id(21)];
const OLD = '2026-05-01T10:00:00.000Z';
const NOW = new Date('2026-06-10T10:00:00.000Z');
const LATER = new Date('2026-06-10T11:00:00.000Z');

const dbs: HomebaseDB[] = [];
let counter = 0;
afterEach(async () => {
  for (const db of dbs.splice(0)) await db.delete();
});

async function rules(): Promise<ImportRules> {
  const own = await Promise.all(modules.map((m) => m.importRules?.()));
  return Object.assign({}, catalogImportRules, ...own) as ImportRules;
}

const row = (rowId: string, household: string, data: Record<string, unknown>): SyncRow => ({
  id: rowId,
  household_id: household,
  created_by: ME,
  created_at: OLD,
  updated_at: OLD,
  deleted_at: null,
  server_updated_at: OLD,
  ...data,
});

async function openDb({ otherRole = 'owner' } = {}) {
  const db = new HomebaseDB(`import-${++counter}`, syncTables);
  db.userId = ME;
  dbs.push(db);
  const put = (table: string, r: SyncRow) => db.rows(table).put(r);
  await put('households', row(HOME, HOME, { name: 'Familie' }));
  await put('households', row(OTHER, OTHER, { name: 'Garten' }));
  await put('household_members', row(ME_HOME, HOME, { user_id: ME, role: 'owner' }));
  await put('household_members', row(KIM_HOME, HOME, { user_id: KIM, role: 'member' }));
  await put('household_members', row(ME_OTHER, OTHER, { user_id: ME, role: otherRole }));
  return db;
}

const MILK = itemId(HOME, 'milch');
const RICE = itemId(HOME, 'reis');
const DRINKS = id(100);
const [LIST, ENTRY_MILK, ENTRY_RICE, LOCATION, STOCK, TASK, ONCE_DONE, NOTE, SECRET, SERIES, STORE] = Array.from({ length: 11 }, (_, i) => id(200 + i)) as [
  string, string, string, string, string, string, string, string, string, string, string,
];
const PHOTO = `![Foto](datei:${HOME}/notizen/${id(900)}.webp)`;

const item = (name: string, household: string, data: Record<string, unknown> = {}) =>
  row(itemId(household, nameKey(name)), household, {
    name, name_key: nameKey(name), category_id: null, default_quantity: null, default_unit: null, is_favorite: false, use_count: 1,
    last_used_at: null, sort_order: null, merged_into: null, merged_at: null, default_store_id: null, image_path: null, shelf_life_days: null, ...data,
  });
const entry = (rowId: string, household: string, listId: string, itemRow: string, data: Record<string, unknown> = {}) =>
  row(rowId, household, { list_id: listId, item_id: itemRow, quantity: null, unit: null, note: null, category_id: null, store_id: null, priority_id: null, checked_at: null, checked_by: null, ...data });
const event = (rowId: string, household: string, data: Record<string, unknown> = {}) =>
  row(rowId, household, {
    title: 'Chor', starts_on: '2026-06-11', start_time: '19:00:00', ends_on: '2026-06-11', end_time: '20:30:00', location: null, notes: null, color: 'blau',
    participants: [], recurrence: null, visibility: 'household', moved_to_private: false, ...data,
  });
const task = (rowId: string, household: string, data: Record<string, unknown> = {}) =>
  row(rowId, household, {
    title: 'Bad putzen', notes: null, due_on: null, due_time: null, recurrence: null, assigned_to: null, visibility: 'household', category_id: null,
    repeat_mode: null, rotation: null, moved_to_private: false, ...data,
  });
const note = (rowId: string, household: string, data: Record<string, unknown> = {}) =>
  row(rowId, household, { title: 'Urlaub', body_md: 'Text', tags: [], pinned: false, visibility: 'household', moved_to_private: false, ...data });

const finance = (rowId: string, household: string, data: Record<string, unknown> = {}) =>
  row(rowId, household, {
    kind: 'expense', title: 'Strom', category: 'Energie', steps: [{ from: '2026-01-01', cents: 7200, every: 1, due: '2026-01-31' }, { from: '2027-01-01', cents: 7900, every: 1 }],
    once_on: null, ends_on: null, cancel_by: '2027-06-30', notes: null, visibility: 'private', moved_to_private: false, ...data,
  });

const [RECIPE, INGREDIENT] = [id(400), id(401)];
const recipe = (rowId: string, household: string, data: Record<string, unknown> = {}) =>
  row(rowId, household, { title: 'Milchreis', servings: 4, minutes: 30, instructions: 'Kochen.', source_url: null, tags: ['Süß'], image_path: null, ...data });

/** Ein Haushalt mit etwas aus jedem Bereich */
async function fill(db: HomebaseDB) {
  const put = (table: string, r: SyncRow) => db.rows(table).put(r);
  await put('categories', row(presetCategoryId(HOME, 'sonstiges'), HOME, { name: 'Sonstiges', sort_order: 10, icon: 'package', image_path: null }));
  await put('categories', row(DRINKS, HOME, { name: 'Getränke', sort_order: 20, icon: 'cup-soda', image_path: `${HOME}/einkauf/${id(901)}.webp` }));
  await put('stores', row(STORE, HOME, { name: 'dm', sort_order: 10 }));
  await put('items', item('Milch', HOME, { category_id: DRINKS, default_store_id: STORE, use_count: 7, image_path: `${HOME}/einkauf/${id(902)}.webp`, sort_order: 30 }));
  await put('items', item('Reis', HOME));
  await put('shopping_lists', row(LIST, HOME, { name: 'Einkauf', sort_order: 1 }));
  await put('shopping_priorities', row(presetPriorityId(HOME, 'dringend'), HOME, { name: 'Dringend', sort_order: 10, color: 'rot', icon: 'flame' }));
  await put('shopping_priorities', row(normalPriorityId(HOME), HOME, { name: 'Normal', sort_order: 20, color: 'grau', icon: null }));
  await put('shopping_list_entries', entry(ENTRY_MILK, HOME, LIST, MILK, { quantity: 2, category_id: DRINKS, store_id: STORE, priority_id: presetPriorityId(HOME, 'dringend') }));
  await put('shopping_list_entries', entry(ENTRY_RICE, HOME, LIST, RICE, { checked_at: OLD, checked_by: KIM }));
  await put('storage_locations', row(LOCATION, HOME, { name: 'Speisekammer', sort_order: 10, icon: 'cupboard', image_path: null, image_taken_at: null }));
  await put('pantry_stock', row(STOCK, HOME, { item_id: RICE, location_id: LOCATION, quantity: 500, unit: 'g', expires_on: '2027-01-01', note: null, outcome: null, stored_on: null }));
  await put('pantry_minimums', row(minimumId(HOME, RICE), HOME, { item_id: RICE, quantity: 1, unit: 'kg', target_list_id: LIST }));
  await put('tasks', task(TASK, HOME, { due_on: '2026-06-01', recurrence: 'FREQ=WEEKLY', assigned_to: ME_HOME, rotation: [ME_HOME, KIM_HOME] }));
  await put('task_completions', row(completionId(TASK, '2026-06-01'), HOME, { task_id: TASK, due_on: '2026-06-01', completed_at: '2026-06-01T12:00:00.000Z', completed_by: ME_HOME, assigned_to: ME_HOME }));
  await put('tasks', task(ONCE_DONE, HOME, { title: 'Paket holen' }));
  await put('task_completions', row(completionId(ONCE_DONE, null), HOME, { task_id: ONCE_DONE, due_on: null, completed_at: OLD, completed_by: ME_HOME, assigned_to: null }));
  await put('notes', note(NOTE, HOME, { body_md: `Vorher\n${PHOTO}\n- [ ] Pass`, tags: ['Reise'], pinned: true }));
  await put('notes', note(SECRET, HOME, { title: 'Geschenk', visibility: 'private' }));
  await put('finance_entries', finance(id(300), HOME));
  await put('finance_entries', finance(id(301), HOME, { title: 'Haushaltskasse', kind: 'income', cancel_by: null, visibility: 'household' }));
  await put('calendar_events', event(SERIES, HOME, { recurrence: 'FREQ=WEEKLY', reminder_minutes: 60, participants: [ME_HOME, KIM_HOME] }));
  await put('calendar_event_changes', row(changeId(SERIES, '2026-06-18'), HOME, {
    event_id: SERIES, original_on: '2026-06-18', cancelled: true, title: null, starts_on: null, start_time: null, ends_on: null, end_time: null,
    location: null, notes: null, color: 'blau', participants: [], visibility: 'household',
  }));
}

/** Rezept mit einer Zutat und vorgemerkt */
async function fillRecipe(db: HomebaseDB) {
  await db.rows('recipes').put(recipe(RECIPE, HOME, { image_path: `${HOME}/rezepte/${id(903)}.webp` }));
  await db.rows('recipe_ingredients').put(row(INGREDIENT, HOME, { recipe_id: RECIPE, item_id: MILK, quantity: 1, unit: 'l', note: 'warm', section: null, sort_order: 10 }));
  await db.rows('meal_plan_entries').put(
    row(id(402), HOME, { recipe_id: RECIPE, title: null, servings: 4, planned_on: null, slot: null, listed_at: null, cooked_at: null }),
  );
}

async function exported(db: HomebaseDB, householdId = HOME) {
  return parseExport(JSON.stringify(await buildExport(db, syncTables, householdId, ME, NOW, { includePrivate: true })));
}

async function snapshot(db: HomebaseDB) {
  const all: Record<string, SyncRow[]> = {};
  for (const cfg of syncTables) all[cfg.name] = await db.rows(cfg.name).orderBy('id').toArray();
  return all;
}

/** Alles, was vorher da war, ist noch da, und zwar Zeichen für Zeichen gleich */
async function expectUntouched(db: HomebaseDB, before: Record<string, SyncRow[]>) {
  for (const [table, rows] of Object.entries(before)) {
    const after = await db.rows(table).bulkGet(rows.map((r) => r.id));
    expect(after.map((r) => JSON.stringify(r)), table).toEqual(rows.map((r) => JSON.stringify(r)));
  }
}

async function setup(db: HomebaseDB, householdId: string) {
  return { db, tables: syncTables, rules: await rules(), target: { userId: ME, householdId } };
}
const states = (plan: ImportPlan) => {
  const count: Record<string, number> = {};
  for (const u of plan.units.values()) count[u.state] = (count[u.state] ?? 0) + 1;
  return count;
};
const alive = async (db: HomebaseDB, table: string, household: string) =>
  (await db.rows(table).where('household_id').equals(household).toArray()).filter((r) => !r.deleted_at) as (SyncRow & Record<string, any>)[];

describe('Import: nur hinzufügen', () => {
  it('eigener Export in denselben Haushalt: alles ist schon da, nichts zu tun', async () => {
    const db = await openDb();
    await fill(db);
    const s = await setup(db, HOME);
    const plan = await previewImport(s, await exported(db), NOW);
    expect(Object.keys(states(plan))).toEqual(['there']);
    const before = await snapshot(db);
    await expect(applyImport(s, await exported(db), plan, defaultSelection(plan), NOW)).rejects.toThrow('import.error.changed');
    expect(await snapshot(db)).toEqual(before);
    expect(await db._outbox.count()).toBe(0);
  });

  it('in einen leeren Haushalt: alles kommt an, mit eigenen IDs und gültig für den Server', async () => {
    const db = await openDb();
    await fill(db);
    const before = await snapshot(db);
    const file = await exported(db);
    const s = await setup(db, OTHER);
    const plan = await previewImport(s, file, NOW);
    const receipt = await applyImport(s, file, plan, defaultSelection(plan), NOW);
    await expectUntouched(db, before);

    const oldIds = new Set(Object.values(before).flatMap((rows) => rows.map((r) => r.id)));
    let visible = 0;
    for (const cfg of syncTables) {
      if (cfg.scope !== 'household') continue;
      for (const r of await alive(db, cfg.name, OTHER)) {
        if (!receipt.rows.some((x) => x.id === r.id)) continue;
        if (cfg.name !== 'calendar_event_changes') visible++;
        expect(oldIds.has(r.id)).toBe(false);
        expect(cfg.schema.safeParse({ ...r, server_updated_at: OLD }).success, cfg.name).toBe(true);
        for (const [column, parent] of Object.entries(cfg.references ?? {})) {
          if (r[column] == null) continue;
          expect((await db.rows(parent).get(String(r[column])))?.household_id, `${cfg.name}.${column}`).toBe(OTHER);
        }
        expect(await db._outbox.get([cfg.name, r.id])).toBeTruthy();
      }
    }
    expect(receipt.count).toBe(visible);
    expect(JSON.stringify(Object.values(await snapshot(db)).flat().filter((r) => r.household_id === OTHER))).not.toContain(HOME);

    const [milk] = (await alive(db, 'items', OTHER)).filter((i) => i.name === 'Milch');
    expect(milk).toMatchObject({ id: itemId(OTHER, 'milch'), use_count: 7, image_path: null, sort_order: 30 });
    const entries = await alive(db, 'shopping_list_entries', OTHER);
    expect(entries.find((e) => e.item_id === milk!.id)).toMatchObject({ quantity: 2, priority_id: presetPriorityId(OTHER, 'dringend'), store_id: milk!.default_store_id });
    expect(entries.find((e) => e.checked_at)).toMatchObject({ checked_by: ME });
    expect((await alive(db, 'pantry_stock', OTHER))[0]).toMatchObject({ quantity: 500, unit: 'g', stored_on: '2026-05-01' });
    expect((await alive(db, 'pantry_minimums', OTHER))[0]?.id).toBe(minimumId(OTHER, itemId(OTHER, 'reis')));
    // Vorlagen, die der Bereich sonst nie mehr anlegte
    expect((await alive(db, 'categories', OTHER)).map((c) => c.name)).toEqual(expect.arrayContaining(['Sonstiges', 'Getränke']));
    expect((await alive(db, 'categories', OTHER)).filter((c) => c.name === 'Getränke')).toHaveLength(1);
    expect((await alive(db, 'shopping_priorities', OTHER)).filter((c) => c.name === 'Normal')).toHaveLength(1);
  });

  it('Wochenplan: nur offene Gerichte mit einem Tag ab heute, ohne Anspruch auf den Einkauf und zurücknehmbar', async () => {
    const db = await openDb();
    await fill(db);
    await fillRecipe(db);
    const meal = (n: number, data: Record<string, unknown>) =>
      db.rows('meal_plan_entries').put(row(id(n), HOME, { recipe_id: RECIPE, title: null, servings: 2, planned_on: '2026-06-10', slot: 'dinner', listed_at: OLD, cooked_at: null, ...data }));
    await meal(410, {});
    await meal(411, { recipe_id: null, servings: null, title: 'Reste', planned_on: '2026-06-12', slot: 'lunch' });
    await meal(412, { planned_on: '2026-06-09' });
    await meal(413, { cooked_at: OLD });
    await meal(414, { deleted_at: OLD });
    await meal(415, { recipe_id: id(999) });
    const before = await snapshot(db);
    const s = await setup(db, OTHER);
    const file = await exported(db);
    const plan = await previewImport(s, file, NOW);
    expect([...plan.units.values()].filter((u) => u.table === 'meal_plan_entries').map((u) => u.title)).toEqual(['Milchreis', 'Reste']);
    await applyImport(s, file, plan, defaultSelection(plan), NOW);
    await expectUntouched(db, before);
    const [copy] = await alive(db, 'recipes', OTHER);
    const got = (await alive(db, 'meal_plan_entries', OTHER)).sort((a, b) => String(a.planned_on).localeCompare(String(b.planned_on)));
    expect(got).toMatchObject([
      { recipe_id: copy!.id, title: null, servings: 2, planned_on: '2026-06-10', slot: 'dinner', listed_at: null },
      { recipe_id: null, title: 'Reste', servings: null, planned_on: '2026-06-12', slot: 'lunch' },
    ]);
    // Noch einmal: nichts doppelt
    const again = await previewImport(s, file, NOW);
    expect(defaultSelection(again).size).toBe(0);
    await undoImport(db, syncTables, LATER);
    expect(await alive(db, 'meal_plan_entries', OTHER)).toHaveLength(0);
  });

  it('Wochenplan ohne sein Rezept: Der Name bleibt als freier Text', async () => {
    const db = await openDb();
    await fill(db);
    await fillRecipe(db);
    await db.rows('meal_plan_entries').put(row(id(410), HOME, { recipe_id: RECIPE, title: null, servings: 2, planned_on: '2026-06-10', slot: 'dinner', listed_at: null, cooked_at: null }));
    const s = await setup(db, OTHER);
    const file = await exported(db);
    const plan = await previewImport(s, file, NOW);
    await applyImport(s, file, plan, new Set([...defaultSelection(plan)].filter((key) => key.startsWith('meal_plan_entries'))), NOW);
    expect(await alive(db, 'recipes', OTHER)).toHaveLength(0);
    expect(await alive(db, 'meal_plan_entries', OTHER)).toMatchObject([{ recipe_id: null, title: 'Milchreis', servings: null }]);
  });

  it('Rezepte: Zutaten hängen an den Artikeln des Ziels, Vorgemerktes kommt nicht mit, derselbe Titel wird erkannt', async () => {
    const db = await openDb();
    await fill(db);
    await fillRecipe(db);
    const before = await snapshot(db);
    const s = await setup(db, OTHER);
    const file = await exported(db);
    const plan = await previewImport(s, file, NOW);
    await applyImport(s, file, plan, defaultSelection(plan), NOW);
    await expectUntouched(db, before);
    const [copy] = await alive(db, 'recipes', OTHER);
    expect(copy).toMatchObject({ title: 'Milchreis', servings: 4, minutes: 30, tags: ['Süß'], image_path: null });
    expect(copy!.id).not.toBe(RECIPE);
    expect(await alive(db, 'recipe_ingredients', OTHER)).toMatchObject([{ recipe_id: copy!.id, item_id: itemId(OTHER, 'milch'), quantity: 1, unit: 'l', note: 'warm' }]);
    expect(await alive(db, 'meal_plan_entries', OTHER)).toHaveLength(0);

    // In denselben Haushalt: alles schon da
    const own = await setup(db, HOME);
    const again = await previewImport(own, file, NOW);
    expect(again.units.get(`recipes:${RECIPE}`)).toMatchObject({ state: 'there' });
    // Ein eigenes Rezept mit demselben Titel: nur ein Hinweis, nichts wird überschrieben
    await db.rows('recipes').put(recipe(id(404), OTHER));
    const twice = await previewImport(s, file, NOW);
    expect(twice.units.get(`recipes:${RECIPE}`)?.state).not.toBe('new');
  });

  it('Aufgaben: der nächste offene Termin zählt, Erledigtes kommt nicht wieder, nur Mitglieder bleiben zuständig', async () => {
    const db = await openDb();
    await fill(db);
    const s = await setup(db, OTHER);
    const plan = await previewImport(s, await exported(db), NOW);
    expect(plan.units.get(`tasks:${ONCE_DONE}`)).toMatchObject({ state: 'blocked', reason: 'done', title: 'Paket holen' });
    await applyImport(s, await exported(db), plan, defaultSelection(plan), NOW);
    const tasks = await alive(db, 'tasks', OTHER);
    expect(tasks).toHaveLength(1);
    // dran wäre Kim, ist hier aber nicht dabei
    expect(tasks[0]).toMatchObject({ due_on: '2026-06-08', assigned_to: null, rotation: null });
    expect(await alive(db, 'task_completions', OTHER)).toHaveLength(0);
    expect((await alive(db, 'calendar_events', OTHER))[0]).toMatchObject({ participants: [ME_OTHER], reminder_minutes: 60 });
    const [change] = await alive(db, 'calendar_event_changes', OTHER);
    expect(change?.id).toBe(changeId(String(change?.event_id), '2026-06-18'));
  });

  it('Notizen: Fotozeilen fallen weg, Privates bleibt privat', async () => {
    const db = await openDb();
    await fill(db);
    const s = await setup(db, OTHER);
    const file = await exported(db);
    const plan = await previewImport(s, file, NOW);
    const rows = buildRows(plan, syncTables, s.rules, defaultSelection(plan), s.target, NOW);
    expect(rows.privateCount).toBe(2);
    await applyImport(s, file, plan, defaultSelection(plan), NOW);
    const notes = await alive(db, 'notes', OTHER);
    expect(notes.find((n) => n.title === 'Urlaub')).toMatchObject({ body_md: 'Vorher\n- [ ] Pass', tags: ['Reise'], visibility: 'household' });
    expect(notes.find((n) => n.title === 'Geschenk')?.visibility).toBe('private');
  });

  it('dieselbe Datei zweimal: beim zweiten Mal ist alles schon da', async () => {
    const db = await openDb();
    await fill(db);
    const s = await setup(db, OTHER);
    const file = await exported(db);
    const first = await previewImport(s, file, NOW);
    await applyImport(s, file, first, defaultSelection(first), NOW);
    const second = await previewImport(s, file, LATER);
    expect(defaultSelection(second).size).toBe(0);
    expect(states(second)).toEqual({ there: expect.any(Number), blocked: 1 });
  });

  it('gleiche Namen im Ziel werden benutzt und bleiben unverändert, die Liste bekommt einen eigenen Namen', async () => {
    const db = await openDb();
    await fill(db);
    await db.rows('categories').put(row(id(300), OTHER, { name: 'getränke', sort_order: 50, icon: null }));
    await db.rows('items').put(item('Milch', OTHER, { name: 'MILCH', category_id: id(300), use_count: 99 }));
    await db.rows('storage_locations').put(row(id(301), OTHER, { name: 'Speisekammer', sort_order: 5, icon: null }));
    await db.rows('shopping_lists').put(row(id(302), OTHER, { name: 'Einkauf', sort_order: 4 }));
    await db.rows('pantry_minimums').put(row(minimumId(OTHER, itemId(OTHER, 'reis')), OTHER, { item_id: itemId(OTHER, 'reis'), quantity: 5, unit: 'kg', target_list_id: null }));
    const before = await snapshot(db);
    const s = await setup(db, OTHER);
    const file = await exported(db);
    const plan = await previewImport(s, file, NOW);
    await applyImport(s, file, plan, defaultSelection(plan), NOW);
    await expectUntouched(db, before);
    expect((await alive(db, 'shopping_lists', OTHER)).map((l) => l.name).sort()).toEqual(['Einkauf', 'Einkauf (Import)']);
    expect((await alive(db, 'pantry_stock', OTHER))[0]?.location_id).toBe(id(301));
    expect((await alive(db, 'pantry_minimums', OTHER))[0]?.quantity).toBe(5);
    expect((await alive(db, 'shopping_list_entries', OTHER)).find((e) => e.quantity === 2)?.category_id).toBe(id(300));
  });
});

describe('Import: Gelöschtes und Doppeltes', () => {
  it('hier Gelöschtes wird gezeigt, aber nicht angekreuzt; angekreuzt kommt es als Kopie, der Rest bleibt gelöscht', async () => {
    const db = await openDb();
    await fill(db);
    const file = await exported(db);
    await softDeleteRow(db, 'notes', NOTE, NOW);
    // Wie in der App: Mit der Liste werden ihre Einträge nicht gelöscht
    await softDeleteRow(db, 'shopping_lists', LIST, NOW);
    const before = await snapshot(db);
    const s = await setup(db, HOME);
    const plan = await previewImport(s, file, LATER);
    expect(plan.units.get(`notes:${NOTE}`)?.state).toBe('deleted');
    expect(defaultSelection(plan).size).toBe(0);
    await applyImport(s, file, plan, new Set([`notes:${NOTE}`, `shopping_lists:${LIST}`]), LATER);
    await expectUntouched(db, before);
    expect((await alive(db, 'notes', HOME)).filter((n) => n.title === 'Urlaub')).toHaveLength(1);
    const [list, ...more] = await alive(db, 'shopping_lists', HOME);
    expect([list?.name, more.length]).toEqual(['Einkauf', 0]);
    const entriesOf = async (listId: unknown) => (await alive(db, 'shopping_list_entries', HOME)).filter((e) => e.list_id === listId).map((e) => e.item_id).sort();
    expect(await entriesOf(list?.id)).toEqual([MILK, RICE].sort());
    // Noch einmal: jetzt ist die Kopie da
    const again = await previewImport(s, file, LATER);
    expect(again.units.get(`notes:${NOTE}`)?.state).toBe('there');
    expect(states(again)).toEqual({ there: expect.any(Number) });
    // Auch die Kopie wird gelöscht und wieder geholt
    await softDeleteRow(db, 'shopping_lists', list!.id, LATER);
    const third = await previewImport(s, file, LATER);
    await applyImport(s, file, third, new Set([`shopping_lists:${LIST}`]), LATER);
    const [copy] = await alive(db, 'shopping_lists', HOME);
    expect(copy?.id).not.toBe(list?.id);
    expect(await entriesOf(copy?.id)).toEqual([MILK, RICE].sort());
  });

  it('eine privat gestellte gemeinsame Notiz wird nie angeboten', async () => {
    const db = await openDb();
    await fill(db);
    const file = await exported(db);
    await updateRow(db, 'notes', NOTE, { moved_to_private: true, deleted_at: NOW.toISOString() }, NOW);
    const plan = await previewImport(await setup(db, HOME), file, LATER);
    expect(plan.units.get(`notes:${NOTE}`)).toMatchObject({ state: 'blocked', reason: 'moved' });
  });

  it('gleicher Termin zur selben Zeit: vermutlich doppelt, nicht angekreuzt', async () => {
    const db = await openDb();
    await fill(db);
    await db.rows('calendar_events').put(event(id(310), OTHER, { title: 'chor', start_time: '19:00' }));
    const plan = await previewImport(await setup(db, OTHER), await exported(db), NOW);
    expect(plan.units.get(`calendar_events:${SERIES}`)?.state).toBe('alike');
    expect(defaultSelection(plan).has(`calendar_events:${SERIES}`)).toBe(false);
  });

  it('an einen vorhandenen Termin wird nichts angehängt', async () => {
    const db = await openDb();
    await fill(db);
    const file = await exported(db);
    await db.rows('calendar_event_changes').clear();
    const plan = await previewImport(await setup(db, HOME), file, NOW);
    expect([...plan.units.values()].filter((u) => u.table === 'calendar_event_changes')).toHaveLength(0);
  });

  it('vergessene Artikel bleiben vergessen, umbenannte führen zum neuen Namen', async () => {
    const db = await openDb();
    await fill(db);
    const oat = item('Hafermilch', OTHER);
    await db.rows('items').put(oat);
    await db.rows('items').put(item('Milch', OTHER, { deleted_at: OLD, merged_into: oat.id, merged_at: OLD }));
    await db.rows('items').put(item('Reis', OTHER, { deleted_at: OLD }));
    const before = await snapshot(db);
    const s = await setup(db, OTHER);
    const file = await exported(db);
    const plan = await previewImport(s, file, NOW);
    await applyImport(s, file, plan, defaultSelection(plan), NOW);
    await expectUntouched(db, before);
    expect((await alive(db, 'shopping_list_entries', OTHER)).map((e) => e.item_id).sort()).toEqual([oat.id, itemId(OTHER, 'reis')].sort());
  });

  it('ein vergessener Artikel, der noch auf der Liste steht, behält im Export seinen Namen', async () => {
    const db = await openDb();
    await fill(db);
    await softDeleteRow(db, 'items', RICE, NOW);
    const s = await setup(db, OTHER);
    const file = await exported(db);
    const plan = await previewImport(s, file, NOW);
    expect(plan.units.get(`shopping_list_entries:${ENTRY_RICE}`)?.title).toBe('Reis');
    await applyImport(s, file, plan, new Set([`shopping_lists:${LIST}`]), NOW);
    expect((await alive(db, 'items', OTHER)).map((i) => i.name).sort()).toEqual(['Milch', 'Reis']);
  });
});

describe('Import: Auswahl und Sicherheit', () => {
  it('nur eine Liste gewählt: Einträge und ihre Artikel kommen mit, sonst nichts', async () => {
    const db = await openDb();
    await fill(db);
    const s = await setup(db, OTHER);
    const file = await exported(db);
    const plan = await previewImport(s, file, NOW);
    const receipt = await applyImport(s, file, plan, new Set([`shopping_lists:${LIST}`]), NOW);
    expect(receipt.count).toBe(5); // Liste, 2 Einträge, 2 Artikel
    expect(await alive(db, 'notes', OTHER)).toHaveLength(0);
    expect(await alive(db, 'stores', OTHER)).toHaveLength(0);
    const [milk] = (await alive(db, 'items', OTHER)).filter((i) => i.name === 'Milch');
    // „Getränke“ gibt es im Ziel als Vorlage
    expect((await db.rows('categories').get(String(milk?.category_id)))?.name).toBe('Getränke');
    expect((await alive(db, 'items', OTHER)).find((i) => i.name === 'Reis')?.category_id).toBe(presetCategoryId(OTHER, 'sonstiges'));
  });

  it('hat sich seit der Vorschau etwas geändert, wird gar nichts gespeichert', async () => {
    const db = await openDb();
    await fill(db);
    const s = await setup(db, OTHER);
    const file = await exported(db);
    const plan = await previewImport(s, file, NOW);
    await db.rows('stores').put(row(id(320), OTHER, { name: 'DM', sort_order: 1 }));
    const before = await snapshot(db);
    await expect(applyImport(s, file, plan, defaultSelection(plan), NOW)).rejects.toThrow('import.error.changed');
    expect(await snapshot(db)).toEqual(before);
    expect(await db._outbox.count()).toBe(0);
  });

  it('scheitert das Speichern mittendrin, ist nichts gespeichert', async () => {
    const db = await openDb();
    await fill(db);
    const s = await setup(db, OTHER);
    const file = await exported(db);
    const plan = await previewImport(s, file, NOW);
    const before = await snapshot(db);
    db.rows('calendar_events').hook('creating', () => {
      throw new Error('voll');
    });
    await expect(applyImport(s, file, plan, defaultSelection(plan), NOW)).rejects.toThrow();
    expect(await snapshot(db)).toEqual(before);
    expect(await db._outbox.count()).toBe(0);
    expect(await lastImport(db)).toBeNull();
  });

  it('Gäste können nichts importieren', async () => {
    const db = await openDb({ otherRole: 'guest' });
    await fill(db);
    const s = await setup(db, OTHER);
    const file = await exported(db);
    const plan = await previewImport(s, file, NOW);
    await expect(applyImport(s, file, plan, defaultSelection(plan), NOW)).rejects.toThrow('guest.readOnly');
    expect(await alive(db, 'items', OTHER)).toHaveLength(0);
  });

  it('nicht mehr dabei: weder importieren noch zurücknehmen', async () => {
    const db = await openDb();
    await fill(db);
    const s = await setup(db, OTHER);
    const file = await exported(db);
    const plan = await previewImport(s, file, NOW);
    const leave = (deleted_at: string | null) => db.rows('household_members').update(ME_OTHER, { deleted_at });
    await leave(OLD);
    await expect(applyImport(s, file, plan, defaultSelection(plan), NOW)).rejects.toThrow('import.error.access');
    expect(await db._outbox.count()).toBe(0);
    await leave(null);
    await applyImport(s, file, plan, defaultSelection(plan), NOW);
    await leave(OLD);
    const before = await snapshot(db);
    await expect(undoImport(db, syncTables, LATER)).rejects.toThrow('import.error.access');
    expect(await snapshot(db)).toEqual(before);
  });

  it('langer Listenname mit Emoji an der Schnittstelle: nie ein halbes Zeichen', async () => {
    const db = await openDb();
    const s = await setup(db, OTHER);
    for (let pad = 40; pad < 60; pad++) {
      const name = `${'a'.repeat(pad)}😀`;
      const list = { ...row(id(420), HOME, { name, sort_order: 1 }) };
      const file = parseExport(JSON.stringify({ format: 'homebase-export', version: 1, household_id: HOME, tables: { shopping_lists: [list] } }));
      await db.rows('shopping_lists').put(row(id(421), OTHER, { name, sort_order: 1 }));
      const plan = await previewImport(s, file, NOW);
      const [added] = buildRows(plan, syncTables, s.rules, defaultSelection(plan), s.target, NOW).added;
      if (!added) continue; // länger als erlaubt
      expect(String(added.rows[0]!.name)).toMatch(/ \(Import\)$/);
      expect(encodeURIComponent(String(added.rows[0]!.name))).toBeTruthy(); // wirft bei halben Zeichen
    }
  });

  it('absurde Zeitpunkte in der Datei: gesperrt oder begrenzt, nie eine endlose Rechnung', async () => {
    const db = await openDb();
    const s = await setup(db, OTHER);
    const file = parseExport(
      JSON.stringify({
        format: 'homebase-export', version: 1, household_id: HOME,
        tables: {
          items: [item('Reis', HOME)],
          pantry_stock: [row(id(430), HOME, { item_id: RICE, quantity: 1, expires_on: '2200-01-01' })],
          tasks: [task(id(431), HOME, { due_on: '2026-06-01', recurrence: 'FREQ=DAILY' })],
          task_completions: [
            row(id(432), HOME, { task_id: id(431), due_on: '2026-06-01', completed_at: '9999-12-31T00:00:00.000Z' }),
            row(id(433), HOME, { task_id: id(431), due_on: '9999-12-31', completed_at: OLD }),
          ],
        },
      }),
    );
    const start = Date.now();
    const plan = await previewImport(s, file, NOW);
    expect(Date.now() - start).toBeLessThan(1000);
    expect(plan.units.get(`pantry_stock:${id(430)}`)?.state).toBe('blocked');
    expect(plan.units.get(`tasks:${id(431)}`)?.state).toBe('new');
  });

  it('ein beschädigter Tag einer Serie wird genannt, die Serie kommt trotzdem', async () => {
    const db = await openDb();
    await fill(db);
    const raw = JSON.parse(JSON.stringify(await buildExport(db, syncTables, HOME, ME, NOW, { includePrivate: true })));
    raw.tables.calendar_event_changes[0].original_on = 'kaputt';
    const plan = await previewImport(await setup(db, OTHER), parseExport(JSON.stringify(raw)), NOW);
    expect(plan.units.get(`calendar_events:${SERIES}`)?.state).toBe('new');
    const [day] = [...plan.units.values()].filter((u) => u.table === 'calendar_event_changes');
    expect(day).toMatchObject({ state: 'blocked', reason: 'broken' });
    expect(day?.title).toContain('Chor');
  });

  it('neu geprüft: Abgewähltes bleibt abgewählt', async () => {
    const db = await openDb();
    await fill(db);
    const s = await setup(db, OTHER);
    const file = await exported(db);
    const plan = await previewImport(s, file, NOW);
    const selection = defaultSelection(plan);
    selection.delete(`notes:${NOTE}`);
    await db.rows('stores').put(row(id(320), OTHER, { name: 'DM', sort_order: 1 }));
    const next = await previewImport(s, file, NOW);
    const kept = keepSelection(plan, selection, next);
    expect(kept.has(`notes:${NOTE}`)).toBe(false);
    expect(kept.has(`notes:${SECRET}`)).toBe(true);
    expect(kept.has(`stores:${STORE}`)).toBe(false);
  });

  it('kaputte und fremde Inhalte: ganze Datei abgelehnt oder einzelne Zeilen gesperrt, unbekannte Spalten fallen weg', async () => {
    expect(() => parseExport('hallo')).toThrow('import.error.format');
    expect(() => parseExport('{"format":"homebase-export","version":2,"tables":{}}')).toThrow('import.error.version');
    expect(() => parseExport(JSON.stringify({ format: 'homebase-export', version: 1, household_id: 'x', tables: {} }))).toThrow('import.error.format');

    const db = await openDb();
    const s = await setup(db, OTHER);
    const file = parseExport(
      JSON.stringify({
        format: 'homebase-export', version: 1, exported_at: OLD, household_id: HOME,
        tables: {
          notes: [
            { ...note(id(400), HOME), server_only: 1, created_by: KIM, title: 'gut\u0000' },
            { ...note(id(401), HOME), title: '' },
            { ...note(id(402), HOME), visibility: 'public' },
            { id: 'keine-id', title: 'x' },
            null,
          ],
          pantry_stock: [row(id(403), HOME, { item_id: id(999), quantity: 1 })],
          tasks: [task(id(404), HOME, { due_on: '2026-02-31' }), task(id(405), HOME, { recurrence: 'FREQ=WEEKLY' })],
          household_members: [row(id(406), OTHER, { user_id: KIM, role: 'owner' })],
          households: [row(OTHER, OTHER, { name: 'gekapert' })],
          _meta: [{ id: id(407) }],
        },
      }),
    );
    const plan = await previewImport(s, file, NOW);
    expect(states(plan)).toEqual({ new: 1, blocked: 5 });
    const before = await snapshot(db);
    await applyImport(s, file, plan, defaultSelection(plan), NOW);
    await expectUntouched(db, before);
    const [saved] = await alive(db, 'notes', OTHER);
    expect(saved).toMatchObject({ title: 'gut', created_by: ME });
    expect(saved).not.toHaveProperty('server_only');
    expect(await db.rows('household_members').count()).toBe(3);
  });

  it('zwei Kategorien mit demselben Namen in der Datei werden eine', async () => {
    const db = await openDb();
    await fill(db);
    await db.rows('categories').put(row(id(330), HOME, { name: 'GETRÄNKE', sort_order: 40, icon: null }));
    await db.rows('items').put(item('Saft', HOME, { category_id: id(330) }));
    const s = await setup(db, OTHER);
    const file = await exported(db);
    const plan = await previewImport(s, file, NOW);
    await applyImport(s, file, plan, defaultSelection(plan), NOW);
    const drinks = (await alive(db, 'categories', OTHER)).filter((c) => nameKey(c.name) === 'getränke');
    expect(drinks).toHaveLength(1);
    const items = await alive(db, 'items', OTHER);
    expect(items.filter((i) => i.category_id === drinks[0]!.id).map((i) => i.name).sort()).toEqual(['Milch', 'Saft']);
  });
});

describe('Import zurücknehmen', () => {
  async function imported() {
    const db = await openDb();
    await fill(db);
    await db.rows('notes').put(note(id(500), OTHER, { title: 'Eigene' }));
    const before = await snapshot(db);
    const s = await setup(db, OTHER);
    const file = await exported(db);
    const plan = await previewImport(s, file, NOW);
    const receipt = await applyImport(s, file, plan, defaultSelection(plan), NOW);
    return { db, before, receipt, s, file };
  }

  it('entfernt alles Importierte und lässt Vorhandenes in Ruhe', async () => {
    const { db, before, receipt } = await imported();
    const result = await undoImport(db, syncTables, LATER);
    expect(result).toMatchObject({ removed: receipt.count, kept: 0 });
    await expectUntouched(db, before);
    expect((await alive(db, 'notes', OTHER)).map((n) => n.title)).toEqual(['Eigene']);
    expect(await alive(db, 'items', OTHER)).toHaveLength(0);
    expect(await lastImport(db)).toBeNull();
  });

  it('Geändertes und Benutztes bleibt, samt allem, was es braucht', async () => {
    const { db } = await imported();
    const [event1] = await alive(db, 'calendar_events', OTHER);
    await updateRow(db, 'calendar_events', event1!.id, { title: 'Chorprobe' }, LATER);
    // Jemand anderes setzt Reis auf eine eigene Liste
    await putRow(db, 'shopping_lists', row(id(510), OTHER, { name: 'Neu', sort_order: 9 }));
    await putRow(db, 'shopping_list_entries', entry(id(511), OTHER, id(510), itemId(OTHER, 'reis')));
    await undoImport(db, syncTables, LATER);
    expect((await alive(db, 'items', OTHER)).map((i) => i.name)).toEqual(['Reis']);
    expect((await alive(db, 'calendar_events', OTHER)).map((e) => e.title)).toEqual(['Chorprobe']);
    expect(await alive(db, 'calendar_event_changes', OTHER)).toHaveLength(1);
    expect(await alive(db, 'pantry_stock', OTHER)).toHaveLength(0);
  });

  it('Wiederhergestelltes ist danach wieder gelöscht wie zuvor', async () => {
    const db = await openDb();
    await fill(db);
    const file = await exported(db);
    await softDeleteRow(db, 'items', MILK, NOW);
    const s = await setup(db, HOME);
    const plan = await previewImport(s, file, LATER);
    expect(plan.units.get(`items:${MILK}`)?.state).toBe('deleted');
    await applyImport(s, file, plan, new Set([`items:${MILK}`]), LATER);
    expect((await db.rows('items').get(MILK))?.deleted_at).toBeNull();
    await undoImport(db, syncTables, new Date('2026-06-10T12:00:00.000Z'));
    // Milch stand schon vorher auf der Liste, obwohl sie vergessen war: wieder genauso
    expect((await db.rows('items').get(MILK))?.deleted_at).toBe(NOW.toISOString());
  });

  it('Wiederhergestelltes, das seitdem jemand neu benutzt, bleibt', async () => {
    const db = await openDb();
    await fill(db);
    const file = await exported(db);
    await softDeleteRow(db, 'items', MILK, NOW);
    const s = await setup(db, HOME);
    const plan = await previewImport(s, file, LATER);
    await applyImport(s, file, plan, new Set([`items:${MILK}`]), LATER);
    const after = '2026-06-10T11:30:00.000Z';
    await putRow(db, 'shopping_list_entries', { ...entry(id(520), HOME, LIST, MILK), created_at: after, updated_at: after });
    expect(await undoImport(db, syncTables, new Date('2026-06-10T12:00:00.000Z'))).toMatchObject({ removed: 0, kept: 1 });
    expect((await db.rows('items').get(MILK))?.deleted_at).toBeNull();
  });

  it('zurückgenommen und erneut importiert: Artikel finden wieder ihr Geschäft', async () => {
    const { db, s, file } = await imported();
    await undoImport(db, syncTables, LATER);
    const again = new Date('2026-06-10T12:00:00.000Z');
    const plan = await previewImport(s, file, again);
    const all = new Set([...plan.units.values()].filter((u) => u.state === 'deleted' && !u.parent).map((u) => u.key));
    await applyImport(s, file, plan, all, again);
    const [store] = await alive(db, 'stores', OTHER);
    expect((await alive(db, 'items', OTHER)).find((i) => i.name === 'Milch')?.default_store_id).toBe(store!.id);
  });

  it('ein wiederhergestellter Mindestbestand hat danach wieder die alten Werte', async () => {
    const db = await openDb();
    await fill(db);
    const file = await exported(db);
    const key = minimumId(HOME, RICE);
    await updateRow(db, 'pantry_minimums', key, { quantity: 9, deleted_at: NOW.toISOString() }, NOW);
    const s = await setup(db, HOME);
    const plan = await previewImport(s, file, LATER);
    await applyImport(s, file, plan, new Set([`pantry_minimums:${key}`]), LATER);
    expect(await db.rows('pantry_minimums').get(key)).toMatchObject({ quantity: 1, deleted_at: null });
    await undoImport(db, syncTables, new Date('2026-06-10T12:00:00.000Z'));
    expect(await db.rows('pantry_minimums').get(key)).toMatchObject({ quantity: 9, deleted_at: NOW.toISOString() });
  });

  it('Finanzen: jeder Topf bleibt, was er war, alle Beträge kommen mit; eine IBAN kommt nicht herein', async () => {
    const db = await openDb();
    await fill(db);
    await db.rows('finance_entries').put(finance(id(302), HOME, { title: 'Miete', notes: 'an DE89 3704 0044 0532 0130 00' }));
    const s = await setup(db, OTHER);
    const file = await exported(db);
    const plan = await previewImport(s, file, NOW);
    expect(plan.units.get(`finance_entries:${id(302)}`)).toMatchObject({ state: 'blocked', reason: 'iban', title: 'Miete' });
    await applyImport(s, file, plan, defaultSelection(plan), NOW);
    const rows = (await alive(db, 'finance_entries', OTHER)).sort((a, b) => (a.title < b.title ? -1 : 1));
    expect(rows.map((r) => [r.title, r.visibility])).toEqual([['Haushaltskasse', 'household'], ['Strom', 'private']]);
    expect(rows[1]!.steps).toEqual(finance(id(300), HOME).steps);
  });

  it('große Datei (6000 Einträge) in wenigen Sekunden', async () => {
    const db = await openDb();
    await db.rows('notes').bulkPut(Array.from({ length: 3000 }, (_, i) => note(id(10_000 + i), HOME, { title: `Notiz ${i}` })));
    await db.rows('items').bulkPut(Array.from({ length: 3000 }, (_, i) => item(`Artikel ${i}`, HOME)));
    const s = await setup(db, OTHER);
    const file = await exported(db);
    const start = Date.now();
    const plan = await previewImport(s, file, NOW);
    const receipt = await applyImport(s, file, plan, defaultSelection(plan), NOW);
    expect(receipt.count).toBe(6000);
    expect(Date.now() - start).toBeLessThan(8000);
  });
});
