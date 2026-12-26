import { describe, expect, it } from 'vitest';
import type { CategoryRow, ItemRow } from '@/shared/catalog/tables';
import { priorityInfo } from './priorities';
import type { ShoppingEntryRow } from './tables';
import { openByList } from './tile';

describe('Offene Einträge je Liste (Kachel und Widget)', () => {
  const items = ['Milch', 'Seife', 'Brot'].map((name) => ({ id: name, name, sort_order: null, deleted_at: null })) as unknown as ItemRow[];
  const categories = [
    { id: 'essen', name: 'Essen', sort_order: 1, deleted_at: null },
    { id: 'bad', name: 'Bad', sort_order: 0, deleted_at: null },
  ] as unknown as CategoryRow[];
  const entry = (list_id: string, item_id: string, checked_at: string | null = null) =>
    ({ id: list_id + item_id, list_id, item_id, category_id: item_id === 'Seife' ? 'bad' : 'essen', checked_at, deleted_at: null, priority_id: null }) as unknown as ShoppingEntryRow;

  it('nach Kategorie sortiert, ohne Abgehaktes, nur die gefragten Listen, leere bleiben stehen', () => {
    const entries = [entry('a', 'Milch'), entry('a', 'Seife'), entry('a', 'Brot', '2026-12-20'), entry('c', 'Brot')];
    const result = openByList([{ id: 'a' }, { id: 'b' }], entries, items, categories, priorityInfo([], 'h'));
    expect(result.map(({ list, entries: open }) => [list.id, open.map((e) => e.name)])).toEqual([['a', ['Seife', 'Milch']], ['b', []]]);
  });
});
