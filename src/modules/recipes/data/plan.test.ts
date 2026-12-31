import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { catalogTables, type ItemRow } from '@/shared/catalog/tables';
import { HomebaseDB } from '@/shared/db/database';
import { createRow, updateRow } from '@/shared/db/repository';
import { foundationTables } from '@/shared/household/tables';
import { setMinimum } from '@/modules/pantry/data/minimums';
import { addStock } from '@/modules/pantry/data/repository';
import { pantryTables, type StockRow } from '@/modules/pantry/data/tables';
import { addToList, createList } from '@/modules/shopping/data/repository';
import { shoppingTables, type ShoppingEntryRow } from '@/modules/shopping/data/tables';
import { cookQuestion, planTake, whatCanICook } from './cook';
import { dishes, isSettled, loadKitchen, mealOf, viewRecipe, viewWeek } from './kitchen';
import { changePlan, cookMeal, deductStock, planMeal, removeMeal, saveRecipe, shopRecipe, shopWeek, undoCooking, undoMeals, undoShopRecipe, type MealPlan } from './repository';
import { recipeTables, type MealRow } from './tables';

/** Wochenplan, Einkauf für die Woche und Kochen (VISION 6.4a). 2026-12-28 ist ein Montag. */

const ctx = { userId: '11111111-1111-4111-8111-111111111111', householdId: '22222222-2222-4222-8222-222222222222' };
const MONDAY = '2026-12-28';
const TODAY = '2026-12-29';
const NOW = new Date('2026-12-29T10:00:00Z');
const LATER = new Date('2026-12-29T11:00:00Z');
let counter = 0;
const open: HomebaseDB[] = [];
afterEach(async () => {
  for (const db of open.splice(0)) {
    db.close();
    await db.delete();
  }
});

type A = [number | null, string | null];
const typed = (name: string, [quantity, unit]: A) => ({ name, quantity, unit }) as never;

/** Haushalt mit einer Liste, Rezepten (für 2 Portionen) und Vorrat */
async function start(recipes: Record<string, [string, A][]>, stock: [string, A][] = []) {
  const db = new HomebaseDB(`plan-test-${++counter}`, [...foundationTables, ...catalogTables, ...shoppingTables, ...pantryTables, ...recipeTables]);
  open.push(db);
  const list = await createList(db, ctx, 'Einkauf', NOW);
  for (const [id, ingredients] of Object.entries(recipes)) {
    await saveRecipe(
      db,
      ctx,
      id,
      {
        title: id, servings: 2, minutes: null, instructions: '', source_url: null, video_url: null, tags: [],
        ingredients: ingredients.map(([name, [quantity, unit]]) => ({ id: null, name, quantity, unit, note: null, section: null })),
      },
      null,
      NOW,
    );
  }
  for (const [name, amount] of stock) await addStock(db, ctx, typed(name, amount), null, NOW);
  return { db, list };
}
const load = (db: HomebaseDB) => loadKitchen(db, ctx.householdId);
const plan = (day: string, servings: number | null = 2, slot: MealPlan['slot'] = 'dinner'): MealPlan => ({ day, slot, servings });
const put = (db: HomebaseDB, recipeId: string, day: string, servings = 2, now = NOW) => planMeal(db, ctx, { recipeId }, plan(day, servings), TODAY, now);

/** Die Datenbank ordnet nach zufälliger ID */
const byName = (a: unknown[], b: unknown[]) => String(b[0]).localeCompare(String(a[0]), 'de');
async function names(db: HomebaseDB) {
  return new Map(((await db.rows('items').toArray()) as ItemRow[]).map((i) => [i.id, i.name]));
}
async function entries(db: HomebaseDB) {
  const items = await names(db);
  return ((await db.rows('shopping_list_entries').toArray()) as ShoppingEntryRow[]).filter((e) => !e.deleted_at).map((e) => [items.get(e.item_id), e.quantity, e.unit, e.note]).sort(byName);
}
async function stockOf(db: HomebaseDB) {
  const items = await names(db);
  return ((await db.rows('pantry_stock').toArray()) as StockRow[]).filter((s) => !s.deleted_at).map((s) => [items.get(s.item_id), s.quantity, s.unit]).sort(byName);
}
const meals = async (db: HomebaseDB) => ((await db.rows('meal_plan_entries').toArray()) as MealRow[]).filter((m) => !m.deleted_at);

async function press(db: HomebaseDB, id: string, servings = 2, now = LATER) {
  const kitchen = await load(db);
  const picks = new Set(viewRecipe(kitchen, kitchen.recipes.find((r) => r.id === id)!, servings, TODAY).checks.map((c) => c.itemId));
  return shopRecipe(db, ctx, { recipeId: id, servings, listId: null, picks }, TODAY, now);
}
async function pressWeek(db: HomebaseDB, now = LATER, monday = MONDAY) {
  const picks = new Set(viewWeek(await load(db), monday, TODAY).checks.map((c) => c.itemId));
  return shopWeek(db, ctx, { monday, listId: null, picks }, TODAY, now);
}

describe('Anspruch auf Vorrat und Liste', () => {
  it('nur Geplantes beansprucht nichts, erst der Einkauf', async () => {
    const { db } = await start({ A: [['Mehl', [500, 'g']]], B: [['Mehl', [500, 'g']]] }, [['Mehl', [500, 'g']]]);
    await put(db, 'A', '2026-12-30');
    const state = async () => {
      const kitchen = await load(db);
      return viewRecipe(kitchen, kitchen.recipes.find((r) => r.id === 'B')!, 2, TODAY).checks[0]!.result;
    };
    expect((await state()).state).toBe('have');
    // Nichts fehlte, trotzdem gilt der Einkauf danach als erledigt
    const pressed = await press(db, 'A');
    expect(pressed.count).toBe(0);
    expect(isSettled((await meals(db))[0]!)).toBe(true);
    expect(await state()).toMatchObject({ state: 'need', missing: { quantity: 500, unit: 'g' } });
    await undoShopRecipe(db, pressed, LATER);
    expect((await state()).state).toBe('have');
  });

  it('Vorgemerktes behält den Anspruch beim Verschieben, mehr Portionen heben ihn auf', async () => {
    const { db } = await start({ A: [['Mehl', [500, 'g']]] });
    await press(db, 'A');
    await updateRow(db, 'meal_plan_entries', (await meals(db))[0]!.id, { listed_at: null }, NOW);
    const undo = await planMeal(db, ctx, { recipeId: 'A' }, plan('2026-12-30'), TODAY, LATER);
    await undoMeals(db, undo, LATER);
    expect((await meals(db))[0]).toMatchObject({ planned_on: null, slot: null });
    await planMeal(db, ctx, { recipeId: 'A' }, plan('2026-12-30'), TODAY, LATER);
    // Es entsteht keine zweite Planung
    expect(await meals(db)).toHaveLength(1);
    const [meal] = await meals(db);
    expect(meal).toMatchObject({ planned_on: '2026-12-30', slot: 'dinner' });
    expect(isSettled(meal!)).toBe(true);
    await changePlan(db, ctx, meal!.id, plan('2026-12-31', 1), TODAY, LATER);
    expect(isSettled((await meals(db))[0]!)).toBe(true);
    await changePlan(db, ctx, meal!.id, plan('2026-12-31', 4), TODAY, LATER);
    expect(isSettled((await meals(db))[0]!)).toBe(false);
    await press(db, 'A', 4);
    expect(await entries(db)).toEqual([['Mehl', 1000, 'g', null]]);
    expect(isSettled((await meals(db))[0]!)).toBe(true);
    // Inzwischen auf einen anderen Tag gelegt: Das alte „Rückgängig“ lässt Tag und Mahlzeit stehen
    await undoMeals(db, undo, LATER);
    expect((await meals(db))[0]).toMatchObject({ planned_on: '2026-12-31', slot: 'dinner' });
  });

  it('doppelt offline Vorgemerktes wird zusammen verschoben und beendet', async () => {
    const { db } = await start({ A: [['Mehl', [500, 'g']]] });
    await press(db, 'A');
    const [meal] = await meals(db);
    await createRow(db, 'meal_plan_entries', { ...meal!, id: 'zwilling' }, ctx, LATER);
    expect(dishes(await load(db), TODAY)).toHaveLength(1);
    const undo = await removeMeal(db, ctx, meal!.id, TODAY, LATER);
    expect(await meals(db)).toHaveLength(0);
    await undoMeals(db, undo, LATER);
    expect(await meals(db)).toHaveLength(2);
    await put(db, 'A', '2026-12-30');
    expect(await meals(db)).toHaveLength(1);
  });

  it('die nächste offene Planung ist „dieses Gericht“, weitere zählen als andere', async () => {
    const { db } = await start({ A: [['Mehl', [500, 'g']]] }, [['Mehl', [500, 'g']]]);
    await put(db, 'A', '2026-12-31');
    await put(db, 'A', '2026-12-30');
    expect(mealOf(await load(db), 'A', TODAY)?.planned_on).toBe('2026-12-30');
    await press(db, 'A');
    expect(await entries(db)).toEqual([]);
    await cookMeal(db, ctx, { mealId: mealOf(await load(db), 'A', TODAY)!.id }, TODAY, LATER);
    expect(mealOf(await load(db), 'A', TODAY)?.planned_on).toBe('2026-12-31');
    expect((await meals(db)).filter((m) => m.cooked_at)).toHaveLength(1);
    // Mit Tag geht vor ohne Tag
    await createRow(db, 'meal_plan_entries', { recipe_id: 'A', title: null, servings: 2, planned_on: null, slot: null, listed_at: null, cooked_at: null }, ctx, NOW);
    expect(mealOf(await load(db), 'A', TODAY)?.planned_on).toBe('2026-12-31');
  });
});

describe('Einkauf für die Woche', () => {
  const two = { A: [['Mehl', [500, 'g']], ['Eier', [1.5, null]]] as [string, A][], B: [['Mehl', [400, 'g']], ['Eier', [1.5, null]]] as [string, A][] };

  it('rechnet alles zusammen, rundet einmal am Ende, trägt nichts doppelt ein, ein Rückgängig für alles', async () => {
    const { db } = await start(two, [['Mehl', [300, 'g']]]);
    await put(db, 'A', '2026-12-30');
    await put(db, 'B', '2027-01-03');
    const result = await pressWeek(db);
    expect(result.count).toBe(2);
    expect(await entries(db)).toEqual([['Mehl', 600, 'g', null], ['Eier', 3, null, null]]);
    expect((await pressWeek(db)).count).toBe(0);
    expect(await entries(db)).toHaveLength(2);
    await undoShopRecipe(db, result, LATER);
    expect(await entries(db)).toEqual([]);
    expect((await meals(db)).some(isSettled)).toBe(false);
  });

  it.each([['Rezeptseite zuerst', true], ['Woche zuerst', false]])('%s: nichts doppelt', async (_, pageFirst) => {
    const { db } = await start(two);
    await put(db, 'A', '2026-12-30');
    await put(db, 'B', '2026-12-31');
    const steps = [() => press(db, 'A'), () => press(db, 'B'), () => pressWeek(db)];
    for (const step of pageFirst ? steps : steps.reverse()) await step();
    expect(await entries(db)).toEqual([['Mehl', 900, 'g', null], ['Eier', 3, null, null]]);
  });

  it.each([true, false])('dasselbe Rezept zweimal geplant: zählt zweimal, nichts doppelt (Rezeptseite zuerst: %s)', async (pageFirst) => {
    const { db } = await start({ A: [['Mehl', [500, 'g']]] });
    await put(db, 'A', '2026-12-30');
    await put(db, 'A', '2026-12-31');
    const steps = [() => press(db, 'A'), () => pressWeek(db)];
    for (const step of pageFirst ? steps : steps.reverse()) await step();
    await press(db, 'A');
    await pressWeek(db);
    expect(await entries(db)).toEqual([pageFirst ? ['Mehl', 1000, 'g', null] : ['Mehl', 1, 'kg', null]]);
  });

  it('nur offene Gerichte ab heute; außerhalb der Woche zählt nur, was schon eingekauft ist', async () => {
    const { db } = await start({ A: [['Mehl', [500, 'g']]], B: [['Mehl', [400, 'g']]], C: [['Mehl', [300, 'g']]], D: [['Mehl', [200, 'g']]] }, [['Mehl', [500, 'g']]]);
    await put(db, 'A', '2026-12-30');
    await put(db, 'B', '2026-12-28');
    await put(db, 'C', '2027-01-04');
    await planMeal(db, ctx, { title: 'Reste' }, plan('2026-12-31', null), TODAY, NOW);
    expect(viewWeek(await load(db), MONDAY, TODAY).dishes.map((d) => d.recipe.id)).toEqual(['A']);
    expect(viewWeek(await load(db), MONDAY, TODAY).checks[0]!.result.state).toBe('have');
    // D ist vorgemerkt und beansprucht 200 g vom Vorrat
    await press(db, 'D');
    expect(viewWeek(await load(db), MONDAY, TODAY).checks[0]!.result.missing).toEqual({ quantity: 200, unit: 'g' });
    expect(viewWeek(await load(db), '2026-12-21', TODAY).dishes).toEqual([]);
  });

  it('nicht Gewähltes kommt nicht auf die Liste', async () => {
    const { db } = await start(two);
    await put(db, 'A', '2026-12-30');
    const mehl = viewWeek(await load(db), MONDAY, TODAY).checks.find((c) => c.name === 'Mehl')!;
    await shopWeek(db, ctx, { monday: MONDAY, listId: null, picks: new Set([mehl.itemId]) }, TODAY, LATER);
    expect(await entries(db)).toEqual([['Mehl', 500, 'g', null]]);
  });

  it('Notizen stehen je Gericht da und ersetzen sich, egal ob von der Woche oder der Rezeptseite', async () => {
    const { db, list } = await start({ Suppe: [['Zwiebeln', [2, null]]], Kuchen: [['Zwiebeln', [1, null]]] });
    await addToList(db, ctx, list.id, typed('Zwiebeln', [1, 'Netz']), NOW, { note: 'rote' });
    await put(db, 'Suppe', '2026-12-30');
    await put(db, 'Kuchen', '2026-12-31');
    await press(db, 'Suppe');
    expect(await entries(db)).toEqual([['Zwiebeln', 1, 'Netz', 'rote · Für „Suppe“: 2']]);
    await pressWeek(db);
    const both = [['Zwiebeln', 1, 'Netz', 'rote · Für „Suppe“: 2 · Für „Kuchen“: 1']];
    expect(await entries(db)).toEqual(both);
    expect((await pressWeek(db)).count).toBe(0);
    // Noch einmal dieselbe Suppe: ein Eintrag je Titel mit dem gemeinsamen Bedarf
    await put(db, 'Suppe', '2027-01-01');
    await pressWeek(db);
    expect((await entries(db))[0]![3]).toBe('rote · Für „Suppe“: 4 · Für „Kuchen“: 1');
  });
});

describe('Vom Vorrat abziehen', () => {
  const portion = async (db: HomebaseDB, id = 'A', servings = 2) => ({ recipe: (await load(db)).recipes.find((r) => r.id === id)!, servings });

  it('zuerst, was am frühesten abläuft, dann der älteste, Abgelaufenes nie', async () => {
    const { db } = await start({ A: [['Milch', [1.5, 'l']]] }, [['Milch', [1, 'l']], ['Milch', [500, 'ml']], ['Milch', [1, 'l']], ['Milch', [1, 'l']]]);
    const rows = (await db.rows('pantry_stock').orderBy('id').toArray()) as StockRow[];
    const by = (quantity: number) => rows.filter((r) => r.quantity === quantity);
    const [late, old, gone] = by(1);
    const soon = by(500)[0]!;
    await updateRow(db, 'pantry_stock', late!.id, { stored_on: '2026-12-20' }, NOW);
    await updateRow(db, 'pantry_stock', old!.id, { stored_on: '2026-12-01' }, NOW);
    await updateRow(db, 'pantry_stock', gone!.id, { expires_on: '2026-12-28' }, NOW);
    await updateRow(db, 'pantry_stock', soon.id, { expires_on: '2027-01-05' }, NOW);
    const { items, manual } = planTake(await load(db), await portion(db), TODAY);
    expect(items[0]!.takes).toEqual([{ id: soon.id, quantity: 500, unit: 'ml' }, { id: old!.id, quantity: 1000, unit: 'ml' }]);
    expect([items[0]!.before, items[0]!.after]).toEqual([[{ quantity: 2500, unit: 'ml' }], [{ quantity: 1000, unit: 'ml' }]]);
    expect(manual).toEqual([]);
  });

  it('nur dieselbe Art; Küchenmaße, „etwas“ und Unvergleichbares von Hand; reicht es nicht, wird genommen, was da ist', async () => {
    const { db } = await start(
      { A: [['Mehl', [500, 'g']], ['Zwiebeln', [2, null]], ['Öl', [2, 'EL']], ['Eier', [6, null]], ['Zimt', [null, null]], ['Reis', [100, 'g']]] },
      [['Mehl', [200, 'g']], ['Zwiebeln', [1, 'Netz']], ['Öl', [1, 'l']], ['Eier', [10, null]], ['Eier', [null, null]], ['Zimt', [1, null]]],
    );
    const { items, manual } = planTake(await load(db), await portion(db), TODAY);
    expect(items.map((i) => [i.name, i.after])).toEqual([['Mehl', []], ['Eier', [{ quantity: 4, unit: null }]]]);
    expect(manual.map((m) => m.name)).toEqual(['Zwiebeln', 'Öl', 'Zimt']);
  });

  it('abziehen, Mindestbestand füllt die Liste, ein Rückgängig stellt alles zurück', async () => {
    const { db } = await start({ A: [['Mehl', [500, 'g']], ['Eier', [2, null]]] }, [['Mehl', [1, 'kg']], ['Eier', [2, null]]]);
    await put(db, 'A', TODAY);
    const mehl = [...(await names(db))].find(([, name]) => name === 'Mehl')![0];
    await setMinimum(db, ctx, mehl, { quantity: 1, unit: 'kg', targetListId: null }, NOW);
    const before = [await stockOf(db), await entries(db)];
    const mealId = (await meals(db))[0]!.id;
    const cooked = await cookMeal(db, ctx, { mealId }, TODAY, LATER);
    const picks = new Set(planTake(await load(db), await portion(db), TODAY).items.map((i) => i.itemId));
    const taken = await deductStock(db, ctx, { recipeId: 'A', servings: 2, picks }, TODAY, LATER);
    expect(await stockOf(db)).toEqual([['Mehl', 0.5, 'kg']]);
    expect(await entries(db)).toEqual([['Mehl', 500, 'g', null]]);
    await undoCooking(db, cooked!, taken, LATER);
    expect([await stockOf(db), await entries(db)]).toEqual(before);
    expect((await meals(db))[0]!.cooked_at).toBeNull();
  });

  it('nicht geplant gekocht: vermerkt, ohne etwas zu beanspruchen; danach wird nachgefragt', async () => {
    const { db } = await start({ A: [['Mehl', [500, 'g']]] });
    expect(cookQuestion(await load(db), 'A', null, TODAY)).toEqual({ ask: null, meal: null });
    const undo = await cookMeal(db, ctx, { recipeId: 'A', servings: 2, mealId: null }, TODAY, LATER);
    expect(dishes(await load(db), TODAY)).toEqual([]);
    expect(cookQuestion(await load(db), 'A', null, TODAY).ask).toBe('again');
    await undoMeals(db, undo!, LATER);
    expect(await meals(db)).toEqual([]);
  });

  it('nachgefragt wird bei schon Gekochtem und bei einem späteren Tag', async () => {
    const { db } = await start({ A: [['Mehl', [500, 'g']]] });
    await put(db, 'A', '2026-12-31');
    const later = cookQuestion(await load(db), 'A', null, TODAY);
    expect([later.ask, later.meal?.planned_on]).toEqual(['otherDay', '2026-12-31']);
    await put(db, 'A', TODAY);
    const today = cookQuestion(await load(db), 'A', null, TODAY);
    expect([today.ask, today.meal?.planned_on]).toEqual([null, TODAY]);
    const mealId = today.meal!.id;
    await cookMeal(db, ctx, { mealId }, TODAY, LATER);
    // Dieselbe Planung noch einmal, und das Rezept heute noch einmal: Die von Donnerstag bleibt stehen
    expect(cookQuestion(await load(db), 'A', mealId, TODAY)).toEqual({ ask: 'again', meal: null });
    expect(cookQuestion(await load(db), 'A', null, TODAY)).toEqual({ ask: 'again', meal: null });
  });
});

describe('Was kann ich kochen?', () => {
  it('alles da, dann zu prüfen, dann nach Fehlendem; bald Ablaufendes zuerst, ohne Zutaten am Ende', async () => {
    const { db } = await start(
      {
        Leer: [],
        'Zwei fehlen': [['Reis', [1, 'kg']], ['Bohnen', [1, 'Dose']]],
        'Eins fehlt': [['Reis', [1, 'kg']], ['Mehl', [500, 'g']]],
        Prüfen: [['Mehl', [500, 'g']], ['Zwiebeln', [2, null]]],
        'Alles da': [['Mehl', [500, 'g']]],
        'Bald weg': [['Paprika', [1, null]], ['Salz', [5, 'g']]],
      },
      [['Mehl', [1, 'kg']], ['Zwiebeln', [1, 'Netz']], ['Paprika', [2, null]]],
    );
    const items = new Map([...(await names(db))].map(([id, name]) => [name, id]));
    await updateRow(db, 'items', items.get('Salz')!, { is_staple: true }, NOW);
    const paprika = ((await db.rows('pantry_stock').toArray()) as StockRow[]).find((s) => s.item_id === items.get('Paprika'))!;
    await updateRow(db, 'pantry_stock', paprika.id, { expires_on: '2026-12-30' }, NOW);
    const result = whatCanICook(await load(db), TODAY);
    expect(result.map((c) => c.recipe.title)).toEqual(['Bald weg', 'Alles da', 'Prüfen', 'Eins fehlt', 'Zwei fehlen', 'Leer']);
    expect(result[0]!.expiring).toEqual({ name: 'Paprika', days: 1 });
    expect([result[2]!.ask, result[4]!.missing]).toEqual([['Zwiebeln'], ['Reis', 'Bohnen']]);
  });

  it('die Liste zählt nicht als vorhanden; anderen Versprochenes geht ab, soweit es nicht auf der Liste steht', async () => {
    const { db } = await start({ A: [['Mehl', [500, 'g']]], B: [['Mehl', [500, 'g']]] }, [['Mehl', [500, 'g']]]);
    const state = async () => {
      const c = whatCanICook(await load(db), TODAY).find((x) => x.recipe.title === 'B')!;
      return [c.missing, c.claimed];
    };
    await put(db, 'A', '2026-12-30');
    expect(await state()).toEqual([[], []]);
    await press(db, 'A');
    expect(await state()).toEqual([['Mehl'], [{ name: 'Mehl', titles: ['A'] }]]);
    const { id } = (await db.rows('shopping_lists').toArray())[0]!;
    await addToList(db, ctx, id, typed('Mehl', [500, 'g']), LATER);
    expect(await state()).toEqual([[], []]);
    const none = await start({ B: [['Mehl', [500, 'g']]] });
    await addToList(none.db, ctx, none.list.id, typed('Mehl', [500, 'g']), LATER);
    expect(whatCanICook(await load(none.db), TODAY)[0]!.missing).toEqual(['Mehl']);
  });
});

describe('Nachbesserungen nach der Prüfung', () => {
  it('Bedarf, der nur als Notiz auf der Liste steht, kommt nicht noch einmal als Menge dazu', async () => {
    const { db } = await start({ C: [['Zwiebeln', [2, null]], ['Zwiebeln', [100, 'g']]], A: [['Zwiebeln', [200, 'g']]] });
    await press(db, 'C');
    await press(db, 'A');
    const listed = [['Zwiebeln', 200, 'g', 'Für „C“: 2 + 100 g']];
    expect(await entries(db)).toEqual(listed);
    expect((await press(db, 'A')).count).toBe(0);
    expect(await entries(db)).toEqual(listed);
  });

  it('kommt die Menge auf die Liste, fällt die eigene Notiz weg, Rückgängig holt sie zurück', async () => {
    const { db } = await start({ A: [['Zwiebeln', [2, null]]], B: [['Zwiebeln', [100, 'g']]] });
    await put(db, 'A', TODAY);
    await put(db, 'B', TODAY, 2, LATER);
    await pressWeek(db);
    const noted = [['Zwiebeln', null, null, 'Für „A“: 2 · Für „B“: 100 g']];
    expect(await entries(db)).toEqual(noted);
    const pressed = await press(db, 'A');
    expect(await entries(db)).toEqual([['Zwiebeln', 2, null, 'Für „B“: 100 g']]);
    await undoShopRecipe(db, pressed, LATER);
    expect(await entries(db)).toEqual(noted);
  });

  it('Rückgängig nach dem Abziehen lässt stehen, was inzwischen jemand am Vorrat geändert hat', async () => {
    const { db } = await start({ A: [['Mehl', [500, 'g']], ['Eier', [2, null]]] }, [['Mehl', [1000, 'g']], ['Eier', [2, null]]]);
    const cooked = await cookMeal(db, ctx, { recipeId: 'A', servings: 2, mealId: null }, TODAY, LATER);
    const kitchen = await load(db);
    const picks = new Set(kitchen.stock.map((s) => s.item_id));
    const mehl = kitchen.stock.find((s) => s.quantity === 1000)!.id;
    const taken = await deductStock(db, ctx, { recipeId: 'A', servings: 2, picks }, TODAY, LATER);
    await updateRow(db, 'pantry_stock', mehl, { quantity: 300 }, LATER);
    await undoCooking(db, cooked!, taken, LATER);
    expect(await stockOf(db)).toEqual([['Mehl', 300, 'g'], ['Eier', 2, null]]);
  });

  it('Rückgängig nach dem Vormerken löscht nicht, was inzwischen einen Tag hat', async () => {
    const { db } = await start({ A: [['Mehl', [500, 'g']]] });
    const pressed = await press(db, 'A');
    await put(db, 'A', '2026-12-30');
    await undoShopRecipe(db, pressed, LATER);
    expect((await meals(db)).map((m) => [m.planned_on, m.listed_at])).toEqual([['2026-12-30', null]]);
  });

  it('dasselbe Rezept zweimal, nur als Notiz auf der Liste: Der Rest bleibt in der Notiz, nichts fehlt', async () => {
    const { db } = await start({ A: [['Zwiebeln', [100, 'g']]], B: [['Zwiebeln', [2, null]]] });
    await put(db, 'A', '2026-12-30');
    await put(db, 'A', '2027-01-01');
    await put(db, 'B', '2026-12-31', 2, LATER);
    await pressWeek(db);
    expect(await entries(db)).toEqual([['Zwiebeln', null, null, 'Für „A“: 200 g · Für „B“: 2']]);
    await press(db, 'A');
    expect(await entries(db)).toEqual([['Zwiebeln', 100, 'g', 'Für „A“: 100 g · Für „B“: 2']]);
    await press(db, 'A');
    expect(await entries(db)).toEqual([['Zwiebeln', 200, 'g', 'Für „B“: 2']]);
    expect((await press(db, 'A')).count).toBe(0);
  });

  it('liest auch Einheiten in der Mehrzahl, die es nur in Rezepten gibt', async () => {
    const { db } = await start({ C: [['Thymian', [3, 'Zweig']], ['Thymian', [1, 'Bund']]], A: [['Thymian', [2, 'Zweig']]] });
    await press(db, 'C');
    await press(db, 'A');
    expect((await press(db, 'A')).count).toBe(0);
    expect(await entries(db)).toEqual([['Thymian', 2, 'Zweig', 'Für „C“: 3 Zweige + 1 Bund']]);
  });
});
