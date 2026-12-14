import { describe, expect, it } from 'vitest';
import { checkUploadOrder } from '@/shared/sync/engine';
import { syncTables } from './modules';

describe('Modul-Registry', () => {
  it('die echten Sync-Tabellen laden Eltern vor Kindern hoch (Fremdschlüssel)', () => {
    expect(() => checkUploadOrder(syncTables)).not.toThrow();
    expect(syncTables.slice(0, 3).map((t) => t.name)).toEqual(['households', 'household_members', 'profiles']);
  });
});

describe('Modul-Registry: Einkauf', () => {
  it('Katalog vor dem Einkauf, alle Tabellen der Migrationen 0004 und 0006 angemeldet', () => {
    const names = syncTables.map((t) => t.name);
    expect(names.slice(3)).toEqual([
      'categories',
      'stores',
      'items',
      'shopping_lists',
      'shopping_priorities',
      'shopping_list_entries',
    ]);
  });
});
