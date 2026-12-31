import { describe, expect, it } from 'vitest';
import { keepProgress, readProgress } from './cookProgress';
import { dishAddress, dishLines } from './dishLines';
import { draftFromPage } from './draft';
import type { MealRow, RecipeRow } from './tables';

const meal = (id: string, data: Partial<MealRow>) =>
  ({ id, created_at: id, deleted_at: null, planned_on: '2026-12-30', slot: 'dinner', recipe_id: null, title: null, servings: null, listed_at: null, cooked_at: null, ...data }) as MealRow;

describe('Gerichte für Kalender und „Heute“', () => {
  it('je Tag nach Mahlzeit, ohne gelöschte Rezepte und ohne Vorgemerktes', () => {
    const recipes = [{ id: 'r1', title: 'Lasagne', deleted_at: null }, { id: 'r2', title: 'Alt', deleted_at: 'x' }] as RecipeRow[];
    const days = dishLines(
      [meal('1', { recipe_id: 'r1' }), meal('2', { title: 'Müsli', slot: 'breakfast' }), meal('3', { recipe_id: 'r2' }), meal('4', { recipe_id: 'r1', planned_on: null, slot: null }), meal('5', { title: 'Weg', deleted_at: 'x' })],
      recipes,
    );
    expect([...days].map(([day, lines]) => [day, lines.map((l) => l.title)])).toEqual([['2026-12-30', ['Müsli', 'Lasagne']]]);
    expect(days.get('2026-12-30')!.map(dishAddress)).toEqual(['/rezepte?ansicht=woche&woche=2026-12-28', '/rezepte?rezept=r1']);
  });
});

describe('Stand im Kochmodus', () => {
  it('bleibt einen Tag, danach und nach „Fertig“ beginnt es von vorn', () => {
    const data = new Map<string, string>();
    const storage = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), removeItem: (k: string) => void data.delete(k) };
    keepProgress('r1', { step: 2, servings: 4, mealId: 'm1' }, 0, storage);
    expect(readProgress('r1', 1000, storage)).toEqual({ step: 2, servings: 4, mealId: 'm1' });
    expect(readProgress('r1', 24 * 60 * 60 * 1000, storage)).toBeNull();
    keepProgress('r1', null, 0, storage);
    expect(data.size).toBe(0);
  });
});

describe('Rezept von einer Webseite', () => {
  it('jede Zeile läuft durch die Erkennung, der Link wird die Quelle', () => {
    const draft = draftFromPage({ title: 'Lasagne', servings: null, minutes: 45, ingredients: ['500 g Hackfleisch', '2 Zwiebeln'], steps: ['Anbraten.', 'Backen.'] }, 'https://rezepte.example.com/lasagne');
    expect(draft).toMatchObject({ title: 'Lasagne', minutes: '45', sourceUrl: 'https://rezepte.example.com/lasagne', videoUrl: '', instructions: 'Anbraten.\nBacken.' });
    expect(draft.ingredients.map((i) => [i.name, i.quantity, i.unit])).toEqual([['Hackfleisch', '500', 'g'], ['Zwiebeln', '2', '']]);
  });
});
