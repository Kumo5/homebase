import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { HomebaseDB } from '@/shared/db/database';
import { readRecent, rememberRecipe, tileRecipes } from './recent';
import { recipeTables, type RecipeRow } from './tables';

const HOUSEHOLD = '22222222-2222-4222-8222-222222222222';
const OTHER = '33333333-3333-4333-8333-333333333333';
const recipe = (id: string, day: string, deleted_at: string | null = null) =>
  ({ id, title: id, created_at: `2026-12-${day}T10:00:00Z`, deleted_at }) as RecipeRow;

let db: HomebaseDB;
afterEach(() => db?.delete());

describe('Zuletzt angesehene Rezepte', () => {
  it('neuestes zuerst, ohne Doppelte, je Haushalt, höchstens zehn; am Rezept und in der Warteschlange ändert sich nichts', async () => {
    db = new HomebaseDB('recent-test', recipeTables);
    for (const id of ['a', 'b', 'a']) await rememberRecipe(db, HOUSEHOLD, id);
    await rememberRecipe(db, OTHER, 'fremd');
    expect(await readRecent(db, HOUSEHOLD)).toEqual(['a', 'b']);
    for (let i = 0; i < 12; i++) await rememberRecipe(db, HOUSEHOLD, `r${i}`);
    expect(await readRecent(db, HOUSEHOLD)).toHaveLength(10);
    expect(await db._outbox.count()).toBe(0);
    expect(await db.rows('recipes').count()).toBe(0);
  });

  it('Kachel: Angesehenes, dann die neuesten; Gelöschtes fällt heraus', () => {
    const all = [recipe('alt', '01'), recipe('neu', '20'), recipe('mitte', '10'), recipe('weg', '21', '2026-12-22'), recipe('älter', '02')];
    expect(tileRecipes(all, []).map((r) => r.id)).toEqual(['neu', 'mitte', 'älter']);
    expect(tileRecipes(all, ['weg', 'alt', 'unbekannt']).map((r) => r.id)).toEqual(['alt', 'neu', 'mitte']);
    expect(tileRecipes(all, ['alt', 'mitte', 'älter', 'neu']).map((r) => r.id)).toEqual(['alt', 'mitte', 'älter']);
  });
});
