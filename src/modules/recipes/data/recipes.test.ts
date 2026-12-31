import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { renameItem, resolveMergedItem } from '@/shared/catalog/repository';
import { catalogTables, type ItemRow } from '@/shared/catalog/tables';
import { HomebaseDB } from '@/shared/db/database';
import { updateRow } from '@/shared/db/repository';
import { foundationTables } from '@/shared/household/tables';
import { pantryTables } from '@/modules/pantry/data/tables';
import { addStock } from '@/modules/pantry/data/repository';
import { addToList, createList, setChecked } from '@/modules/shopping/data/repository';
import { shoppingTables, type ShoppingEntryRow } from '@/modules/shopping/data/tables';
import { draftErrors, draftFromRecipe, draftFromText, inputFrom, parseQuantity } from './draft';
import { activeMeals, loadKitchen, mealOf, viewRecipe } from './kitchen';
import { parseRecipe } from './parseRecipe';
import {
  cookMeal,
  deleteRecipe,
  removeMeal,
  repairMergedIngredients,
  restoreRecipe,
  saveRecipe,
  shopRecipe,
  undoMeals,
  undoShopRecipe,
  type IngredientInput,
  type RecipeInput,
} from './repository';
import { recipeTables, type IngredientRow } from './tables';

const ctx = { userId: '11111111-1111-4111-8111-111111111111', householdId: '22222222-2222-4222-8222-222222222222' };
const TODAY = '2026-12-25';
const NOW = new Date('2026-12-25T10:00:00Z');
const LATER = new Date('2026-12-25T11:00:00Z');
let counter = 0;
const open: HomebaseDB[] = [];
function openDb() {
  const db = new HomebaseDB(`recipes-test-${++counter}`, [...foundationTables, ...catalogTables, ...shoppingTables, ...pantryTables, ...recipeTables]);
  open.push(db);
  return db;
}
afterEach(async () => {
  for (const db of open.splice(0)) {
    db.close();
    await db.delete();
  }
});

type A = [number | null, string | null];
const ing = (name: string, [quantity, unit]: A = [null, null], more: Partial<IngredientInput> = {}): IngredientInput => ({ id: null, name, quantity, unit, note: null, section: null, ...more });
const recipe = (ingredients: IngredientInput[], more: Partial<RecipeInput> = {}): RecipeInput => ({ title: 'Probe', servings: 4, minutes: null, instructions: '', source_url: null, video_url: null, tags: [], ingredients, ...more });
const typed = (name: string, [quantity, unit]: A) => ({ name, quantity, unit }) as never;

async function entries(db: HomebaseDB) {
  const items = new Map(((await db.rows('items').toArray()) as ItemRow[]).map((i) => [i.id, i.name]));
  return ((await db.rows('shopping_list_entries').toArray()) as ShoppingEntryRow[])
    .filter((e) => !e.deleted_at)
    .map((e) => ({ name: items.get(e.item_id), quantity: e.quantity, unit: e.unit, note: e.note, list: e.list_id, checked: Boolean(e.checked_at) }));
}
const everything = async (db: HomebaseDB) => JSON.stringify(await Promise.all(db.tables.filter((t) => t.name !== '_outbox').map((t) => t.toArray())));

/** Rezept anlegen, alles auswählen, was fehlt oder zu prüfen ist, und den Knopf drücken */
async function press(db: HomebaseDB, id: string, servings = 4, listId: string | null = null, now = NOW) {
  const kitchen = await loadKitchen(db, ctx.householdId);
  const picks = new Set(viewRecipe(kitchen, kitchen.recipes.find((r) => r.id === id)!, servings, TODAY).checks.map((c) => c.itemId));
  return shopRecipe(db, ctx, { recipeId: id, servings, listId, picks }, TODAY, now);
}

describe('Nach dem Tipp: was auf der Liste steht (Tabelle in VISION 6.4)', () => {
  const cases: { title: string; need: A[]; stock?: A[]; listed?: A; want: { quantity: number | null; unit: string | null; note?: string | null } | null }[] = [
    { title: '750 g fehlen', need: [[1.5, 'kg']], stock: [[750, 'g']], want: { quantity: 750, unit: 'g' } },
    { title: '250 ml fehlen', need: [[750, 'ml']], stock: [[0.5, 'l']], want: { quantity: 250, unit: 'ml' } },
    { title: 'dazuzählen in der Einheit des Eintrags', need: [[500, 'g']], stock: [[200, 'g']], listed: [0.1, 'kg'], want: { quantity: 0.3, unit: 'kg' } },
    { title: 'ab 1000 g in kg', need: [[1200, 'g']], want: { quantity: 1.2, unit: 'kg' } },
    { title: '1 Packung im Vorrat: volle Menge', need: [[500, 'g']], stock: [[1, 'Packung']], want: { quantity: 500, unit: 'g' } },
    { title: 'nur der Rest nach dem vergleichbaren Teil', need: [[500, 'g']], stock: [[200, 'g'], [1, 'Packung']], want: { quantity: 300, unit: 'g' } },
    { title: 'Eintrag und 1 Netz im Vorrat: erhöht auf 2', need: [[2, null]], stock: [[1, 'Netz']], listed: [1, null], want: { quantity: 2, unit: null } },
    { title: 'Eintrag ohne Menge bekommt sie', need: [[500, 'g']], listed: [null, null], want: { quantity: 500, unit: 'g' } },
    { title: 'andere Einheit bleibt, Bedarf als Notiz', need: [[2, null]], listed: [1, 'Netz'], want: { quantity: 1, unit: 'Netz', note: 'Für „Probe“: 2' } },
    { title: '1 Prise: nur der Artikel', need: [[1, 'Prise']], want: { quantity: null, unit: null, note: null } },
    { title: '1 EL bei 1 l im Vorrat, dazugetippt: nur der Artikel', need: [[1, 'EL']], stock: [[1, 'l']], want: { quantity: null, unit: null, note: null } },
    { title: 'Prise und Eintrag: bleibt unverändert', need: [[1, 'Prise']], listed: [3, 'Packung'], want: { quantity: 3, unit: 'Packung', note: null } },
    { title: 'aufgerundet', need: [[1.5, null]], stock: [[1, null]], want: { quantity: 1, unit: null } },
    { title: 'zwei Arten: ohne Menge, beides in der Notiz', need: [[2, null], [100, 'g']], stock: [[5, null]], want: { quantity: null, unit: null, note: 'Für „Probe“: 2 + 100 g' } },
    { title: 'reicht: nichts', need: [[500, 'g']], stock: [[1, 'kg']], want: null },
    { title: 'Gewicht nie gegen Volumen', need: [[200, 'g']], stock: [[1, 'l']], want: { quantity: 200, unit: 'g' } },
  ];
  it.each(cases)('$title', async ({ need, stock = [], listed, want }) => {
    const db = openDb();
    const list = await createList(db, ctx, 'Einkauf', NOW);
    await saveRecipe(db, ctx, 'r1', recipe(need.map((a) => ing('Zutat', a))), null, NOW);
    for (const a of stock) await addStock(db, ctx, typed('Zutat', a), null, NOW);
    if (listed) await addToList(db, ctx, list.id, typed('Zutat', listed), NOW, { note: null });
    const before = await entries(db);
    const result = await press(db, 'r1');
    const after = await entries(db);
    expect(after).toHaveLength(want ? 1 : 0);
    if (want) expect(after[0]).toMatchObject(want);
    // Noch einmal getippt: Es kommt nichts doppelt dazu
    await press(db, 'r1', 4, null, LATER);
    expect(await entries(db)).toEqual(after);
    // Rückgängig: Liste wie vorher, nichts mehr vorgemerkt
    await undoShopRecipe(db, result, LATER);
    expect(await entries(db)).toEqual(before);
  });

  it('die übliche Menge des Artikels wird bei „1 Prise“ nicht eingesetzt', async () => {
    const db = openDb();
    const list = await createList(db, ctx, 'Einkauf', NOW);
    await saveRecipe(db, ctx, 'r1', recipe([ing('Zimt', [1, 'Prise'])]), null, NOW);
    const [item] = (await db.rows('items').toArray()) as ItemRow[];
    await updateRow(db, 'items', item!.id, { default_quantity: 2, default_unit: 'Packung' }, NOW);
    await press(db, 'r1');
    expect(await entries(db)).toMatchObject([{ name: 'Zimt', quantity: null, unit: null, list: list.id }]);
  });

  it('Abgehaktes bleibt unverändert, zählt aber mit', async () => {
    const db = openDb();
    const list = await createList(db, ctx, 'Einkauf', NOW);
    await saveRecipe(db, ctx, 'r1', recipe([ing('Mehl', [500, 'g'])]), null, NOW);
    const added = await addToList(db, ctx, list.id, typed('Mehl', [300, 'g']), NOW);
    if (added.status !== 'added') throw new Error('nicht eingetragen');
    await setChecked(db, added.entry.id, true, ctx.userId, NOW);
    await press(db, 'r1');
    const rows = await entries(db);
    expect(rows).toHaveLength(2);
    expect(rows.find((e) => e.checked)).toMatchObject({ quantity: 300, unit: 'g' });
    expect(rows.find((e) => !e.checked)).toMatchObject({ quantity: 200, unit: 'g' });
  });

  it('steht der Artikel offen auf einer anderen Liste, wird dort erhöht; ohne Listen entsteht eine', async () => {
    const db = openDb();
    const a = await createList(db, ctx, 'A', NOW);
    const b = await createList(db, ctx, 'B', LATER);
    await saveRecipe(db, ctx, 'r1', recipe([ing('Mehl', [500, 'g']), ing('Eier', [2, null])]), null, NOW);
    await addToList(db, ctx, b.id, typed('Mehl', [100, 'g']), NOW);
    await press(db, 'r1', 4, a.id);
    expect(await entries(db)).toEqual(
      expect.arrayContaining([expect.objectContaining({ name: 'Mehl', quantity: 500, list: b.id }), expect.objectContaining({ name: 'Eier', quantity: 2, list: a.id })]),
    );
    const empty = openDb();
    await saveRecipe(empty, ctx, 'r1', recipe([ing('Mehl', [500, 'g'])]), null, NOW);
    await press(empty, 'r1');
    expect(await entries(empty)).toMatchObject([{ name: 'Mehl', quantity: 500, unit: 'g' }]);
  });
});

describe('Vorgemerktes', () => {
  it('zwei Gerichte teilen sich nicht denselben Vorrat, das eigene zählt nie doppelt', async () => {
    const db = openDb();
    await createList(db, ctx, 'Einkauf', NOW);
    await saveRecipe(db, ctx, 'r1', recipe([ing('Spaghetti', [500, 'g'])]), null, NOW);
    await saveRecipe(db, ctx, 'r2', recipe([ing('Spaghetti', [400, 'g'])], { title: 'Zweites' }), null, NOW);
    await addStock(db, ctx, typed('Spaghetti', [500, 'g']), null, NOW);
    await press(db, 'r1');
    expect(await entries(db)).toHaveLength(0);
    await press(db, 'r2');
    expect(await entries(db)).toMatchObject([{ quantity: 400, unit: 'g' }]);
    // Das erste wächst auf 8 Portionen: nur der Rest
    await press(db, 'r1', 8, null, LATER);
    expect(await entries(db)).toMatchObject([{ quantity: 900, unit: 'g' }]);
    // Weniger Portionen verringern nichts
    await press(db, 'r1', 2, null, LATER);
    expect(await entries(db)).toMatchObject([{ quantity: 900, unit: 'g' }]);
    const kitchen = await loadKitchen(db, ctx.householdId);
    expect(kitchen.meals).toHaveLength(2);
    expect(mealOf(kitchen, 'r1', TODAY)?.servings).toBe(2);
  });

  it('gekocht, entfernt, zu alt oder Rezept gelöscht: zählt nicht mehr', async () => {
    const db = openDb();
    await createList(db, ctx, 'Einkauf', NOW);
    await saveRecipe(db, ctx, 'r1', recipe([ing('Mehl', [500, 'g'])]), null, NOW);
    await press(db, 'r1');
    const active = async (day = TODAY) => activeMeals(await loadKitchen(db, ctx.householdId), day).length;
    expect(await active()).toBe(1);
    expect(await active('2027-01-08')).toBe(1);
    expect(await active('2027-01-09')).toBe(0);
    const mealId = mealOf(await loadKitchen(db, ctx.householdId), 'r1', TODAY)!.id;
    const cook = () => cookMeal(db, ctx, { recipeId: 'r1', servings: 4, mealId }, TODAY, LATER);
    const undo = await cook();
    expect(await active()).toBe(0);
    // Zweites Gerät, zweiter Tipp: nichts passiert
    expect(await cook()).toBeNull();
    await undoMeals(db, undo!, LATER);
    expect(await active()).toBe(1);
    const removed = await removeMeal(db, ctx, mealId, TODAY, LATER);
    expect(await active()).toBe(0);
    expect(await entries(db)).toHaveLength(1);
    await undoMeals(db, removed, LATER);
    await deleteRecipe(db, 'r1', LATER);
    expect(await active()).toBe(0);
    await restoreRecipe(db, 'r1', LATER);
    expect(await active()).toBe(1);
  });

  it('abgelaufener Vorrat zählt nicht, „immer da“ kommt nie auf die Liste', async () => {
    const db = openDb();
    await createList(db, ctx, 'Einkauf', NOW);
    await saveRecipe(db, ctx, 'r1', recipe([ing('Parmesan', [100, 'g']), ing('Salz')]), null, NOW);
    await addStock(db, ctx, typed('Parmesan', [100, 'g']), null, NOW);
    const [post] = await db.rows('pantry_stock').toArray();
    await updateRow(db, 'pantry_stock', post!.id, { expires_on: '2026-12-24' }, NOW);
    const salt = ((await db.rows('items').toArray()) as ItemRow[]).find((i) => i.name === 'Salz')!;
    await updateRow(db, 'items', salt.id, { is_staple: true }, NOW);
    await press(db, 'r1');
    expect(await entries(db)).toMatchObject([{ name: 'Parmesan', quantity: 100, unit: 'g' }]);
  });

  it('Notiz je Gericht: ersetzt die eigene, lässt andere und Selbstgeschriebenes stehen', async () => {
    const db = openDb();
    const list = await createList(db, ctx, 'Einkauf', NOW);
    await addToList(db, ctx, list.id, typed('Zwiebeln', [1, 'Netz']), NOW, { note: 'rote' });
    await saveRecipe(db, ctx, 'r1', recipe([ing('Zwiebeln', [2, null])], { title: 'Suppe' }), null, NOW);
    await saveRecipe(db, ctx, 'r2', recipe([ing('Zwiebeln', [2, null])], { title: 'Kuchen' }), null, NOW);
    await press(db, 'r1');
    await press(db, 'r2');
    expect((await entries(db))[0]?.note).toBe('rote · Für „Suppe“: 2 · Für „Kuchen“: 2');
    const more = await press(db, 'r1', 8, null, LATER);
    expect(more.count).toBe(1);
    expect((await entries(db))[0]?.note).toBe('rote · Für „Kuchen“: 2 · Für „Suppe“: 4');
    await undoShopRecipe(db, more, LATER);
    expect((await entries(db))[0]?.note).toBe('rote · Für „Suppe“: 2 · Für „Kuchen“: 2');
  });

  it('doppelt Vorgemerktes zählt bei anderen Gerichten einmal', async () => {
    const db = openDb();
    await createList(db, ctx, 'Einkauf', NOW);
    await addStock(db, ctx, typed('Mehl', [1, 'kg']), null, NOW);
    await saveRecipe(db, ctx, 'r1', recipe([ing('Mehl', [500, 'g'])]), null, NOW);
    await saveRecipe(db, ctx, 'r2', recipe([ing('Mehl', [500, 'g'])], { title: 'Zwei' }), null, NOW);
    await press(db, 'r1');
    const [meal] = await db.rows('meal_plan_entries').toArray();
    await db.rows('meal_plan_entries').add({ ...meal!, id: 'zweites-geraet' });
    await press(db, 'r2');
    expect(await entries(db)).toEqual([]);
  });

  it('unbekannter Artikel kommt nicht als „…“ auf die Liste, sehr große Mengen bleiben in der Grenze', async () => {
    const db = openDb();
    await createList(db, ctx, 'Einkauf', NOW);
    await saveRecipe(db, ctx, 'r1', recipe([ing('Weg', [1, null]), ing('Viel', [100000, null])], { servings: 1 }), null, NOW);
    const gone = ((await db.rows('items').toArray()) as ItemRow[]).find((i) => i.name === 'Weg')!;
    await db.rows('items').delete(gone.id);
    await press(db, 'r1', 25);
    expect(await entries(db)).toMatchObject([{ name: 'Viel', quantity: 100000 }]);
  });

  it('Rückgängig lässt stehen, was inzwischen jemand geändert hat', async () => {
    const db = openDb();
    await createList(db, ctx, 'Einkauf', NOW);
    await saveRecipe(db, ctx, 'r1', recipe([ing('Mehl', [500, 'g']), ing('Eier', [2, null])]), null, NOW);
    const result = await press(db, 'r1');
    const mehl = ((await db.rows('shopping_list_entries').toArray()) as ShoppingEntryRow[]).find((e) => e.unit === 'g')!;
    await updateRow(db, 'shopping_list_entries', mehl.id, { quantity: 700 }, NOW);
    await undoShopRecipe(db, result, LATER);
    expect(await entries(db)).toMatchObject([{ name: 'Mehl', quantity: 700 }]);
  });
});

describe('Rezept speichern', () => {
  const load = async (db: HomebaseDB, id = 'r1') => {
    const kitchen = await loadKitchen(db, ctx.householdId);
    return inputFrom(draftFromRecipe(kitchen.recipes.find((r) => r.id === id)!, kitchen));
  };

  it('Öffnen und unverändert speichern schreibt nichts', async () => {
    const db = openDb();
    await saveRecipe(db, ctx, 'r1', recipe([ing('Mehl', [333.333, 'g'], { note: 'gesiebt', section: 'Teig' }), ing('Salz')], { minutes: 30, tags: ['Schnell'], instructions: 'Mischen.\n\nBacken.' }), null, NOW);
    const before = await everything(db);
    await db._outbox.clear();
    const same = await load(db);
    await saveRecipe(db, ctx, 'r1', same, same, LATER);
    expect(await everything(db)).toBe(before);
    expect(await db._outbox.count()).toBe(0);
  });

  it('nur Geändertes wird geschrieben; fremde Änderungen bleiben', async () => {
    const db = openDb();
    await saveRecipe(db, ctx, 'r1', recipe([ing('Mehl', [500, 'g']), ing('Eier', [2, null])]), null, NOW);
    const base = await load(db);
    // Kim ergänzt inzwischen eine Zutat, ändert die Eier und die Minuten
    const theirs = await load(db);
    await saveRecipe(db, ctx, 'r1', { ...theirs, minutes: 20, ingredients: [theirs.ingredients[0]!, { ...theirs.ingredients[1]!, quantity: 3 }, ing('Milch', [1, 'l'])] }, theirs, NOW);
    await saveRecipe(db, ctx, 'r1', { ...base, title: 'Neu', ingredients: [{ ...base.ingredients[0]!, quantity: 600 }, base.ingredients[1]!] }, base, LATER);
    const now = await load(db);
    expect(now).toMatchObject({ title: 'Neu', minutes: 20 });
    expect(now.ingredients.map((i) => [i.name, i.quantity])).toEqual([['Mehl', 600], ['Eier', 3], ['Milch', 1]]);
  });

  it('noch einmal speichern (das Foto war gescheitert) verdoppelt nichts', async () => {
    const db = openDb();
    const input = recipe([ing('Mehl', [500, 'g']), ing('Eier', [2, null])]);
    const { ingredientIds: ids } = await saveRecipe(db, ctx, 'r1', input, null, NOW);
    const saved = { ...input, ingredients: input.ingredients.map((i, n) => ({ ...i, id: ids[n]! })) };
    expect(await saveRecipe(db, ctx, 'r1', saved, saved, LATER)).toEqual({ id: 'r1', ingredientIds: ids });
    expect((await load(db)).ingredients.map((i) => i.name)).toEqual(['Mehl', 'Eier']);
  });

  it.each([['ein vorhandenes', false], ['ein gelöschtes', true]])('ein neues Rezept überschreibt nie %s mit derselben ID', async (_, deleted) => {
    const db = openDb();
    await saveRecipe(db, ctx, 'r1', recipe([ing('Mehl', [500, 'g']), ing('Reis')], { title: 'Brot' }), null, NOW);
    if (deleted) await deleteRecipe(db, 'r1', NOW);
    const old = async () => JSON.stringify([await db.rows('recipes').get('r1'), await db.rows('recipe_ingredients').where('recipe_id').equals('r1').toArray()]);
    const before = await old();
    const saved = await saveRecipe(db, ctx, 'r1', recipe([ing('Eier')], { title: 'Anderes' }), null, LATER);
    expect(saved.id).not.toBe('r1');
    expect(await old()).toBe(before);
    const kitchen = await loadKitchen(db, ctx.householdId);
    expect(kitchen.recipes.map((r) => r.title).sort()).toEqual(deleted ? ['Anderes'] : ['Anderes', 'Brot']);
    expect(kitchen.ingredients.get(saved.id)).toHaveLength(1);
  });

  it('umsortieren, entfernen, ergänzen', async () => {
    const db = openDb();
    await saveRecipe(db, ctx, 'r1', recipe([ing('A'), ing('B'), ing('C')]), null, NOW);
    const base = await load(db);
    const [a, , c] = base.ingredients;
    await saveRecipe(db, ctx, 'r1', { ...base, ingredients: [c!, ing('D'), a!] }, base, LATER);
    expect((await load(db)).ingredients.map((i) => i.name)).toEqual(['C', 'D', 'A']);
  });

  it('bekannte Artikel bleiben unberührt, vergessene kommen zurück, neue entstehen', async () => {
    const db = openDb();
    const list = await createList(db, ctx, 'Einkauf', NOW);
    await addToList(db, ctx, list.id, typed('Mehl', [1, 'kg']), NOW);
    await addToList(db, ctx, list.id, typed('Eier', [6, null]), NOW);
    const items = async () => new Map(((await db.rows('items').toArray()) as ItemRow[]).map((i) => [i.name, i]));
    const before = await items();
    await updateRow(db, 'items', before.get('Eier')!.id, { deleted_at: NOW.toISOString() }, NOW);
    await saveRecipe(db, ctx, 'r1', recipe([ing('mehl', [500, 'g']), ing('Eier', [2, null]), ing('Zimt')]), null, LATER);
    const after = await items();
    expect(after.get('Mehl')).toEqual(before.get('Mehl'));
    expect(after.get('Eier')?.deleted_at).toBeNull();
    expect(after.get('Zimt')).toBeTruthy();
    expect(after.size).toBe(3);
  });

  it('Umbenennen eines Artikels zieht die Zutaten mit, einmal genügt', async () => {
    const db = openDb();
    await saveRecipe(db, ctx, 'r1', recipe([ing('Zwiebel', [2, null])]), null, NOW);
    const [old] = (await db.rows('items').toArray()) as ItemRow[];
    await updateRow(db, 'items', old!.id, { is_staple: true }, NOW);
    await renameItem(db, ctx, old!.id, 'Gemüsezwiebel', LATER);
    expect((await load(db)).ingredients[0]?.name).toBe('Gemüsezwiebel');
    expect(await repairMergedIngredients(db, ctx.householdId, LATER)).toBe(1);
    expect(await repairMergedIngredients(db, ctx.householdId, LATER)).toBe(0);
    const [row] = (await db.rows('recipe_ingredients').toArray()) as IngredientRow[];
    const byId = new Map(((await db.rows('items').toArray()) as ItemRow[]).map((i) => [i.id, i]));
    expect(resolveMergedItem(row!.item_id, byId)).toBe(row!.item_id);
    expect(byId.get(row!.item_id)).toMatchObject({ name: 'Gemüsezwiebel', is_staple: true });
  });

  it('aus Text: offene Fragen verhindern das Speichern', () => {
    const draft = draftFromText(parseRecipe('Pfannkuchen\nFür 2 Portionen\nZutaten\n200 g Mehl\n2–3 Eier\nZubereitung\nAlles verrühren.'));
    expect(draftErrors(draft, [])).toEqual({ ingredients: 'open' });
    const answered = { ...draft, ingredients: draft.ingredients.map((i) => ({ ...i, question: null })) };
    expect(draftErrors(answered, [])).toEqual({});
    expect(inputFrom(answered)).toMatchObject({ title: 'Pfannkuchen', servings: 2 });
  });

  it('Mengen im Formular', () => {
    expect([parseQuantity('1,5'), parseQuantity('1/2'), parseQuantity('1 1/2'), parseQuantity('')]).toEqual([1.5, 0.5, 1.5, null]);
    for (const bad of ['viel', '0', '-1', '1/0', '1.2.3']) expect(parseQuantity(bad)).toBeNaN();
  });
});
