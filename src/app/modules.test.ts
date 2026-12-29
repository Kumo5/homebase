import { describe, expect, it } from 'vitest';
import { checkUploadOrder } from '@/shared/sync/engine';
import { syncTables } from './modules';

describe('Modul-Registry', () => {
  it('die echten Sync-Tabellen laden Eltern vor Kindern hoch (Fremdschlüssel)', () => {
    expect(() => checkUploadOrder(syncTables)).not.toThrow();
    expect(syncTables.slice(0, 3).map((t) => t.name)).toEqual(['households', 'household_members', 'profiles']);
  });
});

describe('Modul-Registry: Einkauf, Aufgaben, Kalender, Vorrat, Notizen, Finanzen und Rezepte', () => {
  it('Katalog vor den Modulen, alle Tabellen der Migrationen 0004, 0006, 0008, 0009, 0016, 0018, 0020, 0021, 0023 und 0025 angemeldet', () => {
    const names = syncTables.map((t) => t.name);
    expect(names.slice(3)).toEqual([
      'categories',
      'stores',
      'items',
      'shopping_lists',
      'shopping_priorities',
      'shopping_list_entries',
      'task_categories',
      'tasks',
      'task_completions',
      'cleaning_duty',
      'calendar_events',
      'calendar_event_changes',
      'storage_locations',
      'pantry_stock',
      'pantry_minimums',
      'notes',
      'finance_entries',
      'recipes',
      'recipe_ingredients',
      'meal_plan_entries',
    ]);
  });
});
