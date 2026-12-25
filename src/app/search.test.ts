import 'fake-indexeddb/auto';
import { renderToStaticMarkup } from 'react-dom/server';
import type { ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HomebaseDB } from '@/shared/db/database';
import { findHits, indexEntries, searchWords, snippetOf } from '@/shared/search/match';
import type { SearchEntry } from '@/shared/search/types';
import type { SyncRow } from '@/shared/sync/types';
import { modules, syncTables } from './modules';

/** Was die Suche aus jedem Bereich holt: nur dieser Haushalt, nichts Gelöschtes, nichts fremdes Privates */

const ME = '11111111-1111-4111-8111-111111111111';
const OTHER = '33333333-3333-4333-8333-333333333333';
const HOME = '22222222-2222-4222-8222-222222222222';
const ELSEWHERE = '99999999-9999-4999-8999-999999999999';
const TODAY = '2026-12-25';

const dbs: HomebaseDB[] = [];
let counter = 0;
afterEach(async () => {
  vi.unstubAllGlobals();
  for (const db of dbs.splice(0)) {
    db.close();
    await db.delete();
  }
});

const id = (n: number) => `aaaaaaaa-aaaa-4aaa-8aaa-${String(n).padStart(12, '0')}`;
function setup() {
  const db = new HomebaseDB(`search-${++counter}`, syncTables);
  db.userId = ME;
  dbs.push(db);
  let next = 0;
  const put = async (table: string, row: Record<string, unknown>) => {
    const full = {
      id: id(++next),
      household_id: HOME,
      created_by: ME,
      created_at: '2026-12-01T00:00:00.000Z',
      updated_at: '2026-12-01T00:00:00.000Z',
      server_updated_at: '2026-12-01T00:00:00.000Z',
      deleted_at: null,
      ...row,
    };
    await db.rows(table).put(full as SyncRow);
    return full.id as string;
  };
  const all = async (area: string, personal = false): Promise<SearchEntry[]> => {
    const search = await modules.find((m) => m.id === area)!.search!();
    return search({ db, userId: ME, householdId: HOME, personal, today: TODAY });
  };
  const titles = async (area: string) => (await all(area)).map((e) => e.title);
  return { db, put, all, titles };
}

const DELETED = { deleted_at: '2026-12-02T00:00:00.000Z' };

describe('Einkauf', () => {
  it('Listen und Offenes darauf, nichts Abgehaktes, Gelöschtes oder aus anderen Haushalten', async () => {
    const { put, all } = setup();
    const list = await put('shopping_lists', { name: 'Wochenmarkt', sort_order: 1 });
    const gone = await put('shopping_lists', { name: 'Alte Liste', sort_order: 2, ...DELETED });
    const milk = await put('items', { name: 'Milch', name_key: 'milch' });
    const old = await put('items', { name: 'Apfel', name_key: 'apfel', merged_into: milk, ...DELETED });
    const entry = { list_id: list, item_id: milk, quantity: 2, unit: 'l', note: 'fettarm', checked_at: null };
    await put('shopping_list_entries', entry);
    await put('shopping_list_entries', { ...entry, checked_at: '2026-12-02T00:00:00.000Z' });
    await put('shopping_list_entries', { ...entry, list_id: gone });
    await put('shopping_list_entries', { ...entry, ...DELETED });
    await put('shopping_list_entries', { ...entry, household_id: ELSEWHERE });
    await put('shopping_list_entries', { ...entry, item_id: old, quantity: null, unit: null, note: null });
    const found = await all('shopping');
    expect(found.map((e) => [e.title, e.trailing ?? null])).toEqual([['Wochenmarkt', null], ['Milch', '2 l'], ['Milch', null]]);
    expect(found[1]).toMatchObject({ detail: 'Wochenmarkt', to: `/einkauf?liste=${list}` });
  });
});

describe('Aufgaben', () => {
  const task = { notes: null, due_on: null, due_time: null, recurrence: null, assigned_to: null, visibility: 'household', moved_to_private: false };
  it('Offenes nach Termin, Erledigtes dahinter, fremdes Privates nie', async () => {
    const { put, all } = setup();
    const { completionId } = await import('@/modules/tasks/data/due');
    await put('tasks', { ...task, title: 'Später', due_on: '2026-12-30' });
    const done = await put('tasks', { ...task, title: 'Fertig' });
    await put('task_completions', { id: completionId(done, null), task_id: done, due_on: null, completed_at: '2026-12-24T10:00:00.000Z', completed_by: id(900) });
    await put('tasks', { ...task, title: 'Morgen', due_on: '2026-12-26', due_time: '18:30:00', visibility: 'private' });
    await put('tasks', { ...task, title: 'Fremd', visibility: 'private', created_by: OTHER });
    await put('tasks', { ...task, title: 'Weg', ...DELETED });
    const found = await all('tasks');
    expect(found.map((e) => e.title)).toEqual(['Morgen', 'Später', 'Fertig']);
    expect(found.map((e) => Boolean(e.late))).toEqual([false, false, true]);
    expect(found[0]).toMatchObject({ detail: 'Morgen, 18:30 Uhr', isPrivate: true });
    expect(found[2]!.to).toContain('ansicht=erledigt');
    expect((await all('tasks', true))[0]!.isPrivate).toBe(false);
  });
});

describe('Kalender', () => {
  const event = {
    title: 'Termin', starts_on: TODAY, ends_on: TODAY, start_time: null, end_time: null, location: null, notes: null,
    color: 'blau', participants: [], recurrence: null, visibility: 'household', moved_to_private: false,
  };
  const day = (starts_on: string) => ({ starts_on, ends_on: starts_on });
  it('Kommendes zuerst, Serien einmal mit ihrem nächsten Tag, fremdes Privates nie', async () => {
    const { put, all } = setup();
    await put('calendar_events', { ...event, title: 'Vorbei', ...day('2026-11-02') });
    const series = await put('calendar_events', { ...event, title: 'Training', ...day('2026-12-01'), recurrence: 'FREQ=WEEKLY' });
    await put('calendar_events', { ...event, title: 'Geheim', visibility: 'private', created_by: OTHER });
    await put('calendar_events', { ...event, title: 'Weg', ...DELETED });
    const found = await all('calendar');
    expect(found.map((e) => e.title)).toEqual(['Training', 'Vorbei']);
    expect(found[0]!.to).toBe(`/kalender?ansicht=monat&datum=2026-12-29&termin=${series}&tag=2026-12-29`);
    expect(found[1]!.late).toBe(true);
  });
  it('ein geänderter Tag mit eigenem Text ist ein eigener Treffer, ein nur verschobener nicht', async () => {
    const { put, all } = setup();
    const series = await put('calendar_events', { ...event, title: 'Training', ...day('2026-12-01'), recurrence: 'FREQ=WEEKLY' });
    const change = { ...event, event_id: series, cancelled: false, title: 'Training' };
    await put('calendar_event_changes', { ...change, original_on: '2026-12-29', ...day('2026-12-30') });
    await put('calendar_event_changes', { ...change, original_on: '2027-01-05', title: 'Turnier', ...day('2027-01-05') });
    const found = await all('calendar');
    expect(found.map((e) => e.title)).toEqual(['Training', 'Turnier']);
    // Verschoben auf den 30., geöffnet wird über den Tag der Serie
    expect(found[0]!.to).toContain('datum=2026-12-30');
    expect(found[0]!.to).toContain('tag=2026-12-29');
  });
  it('ist der nächste Tag umbenannt, öffnet der Serientreffer den nächsten mit seinem Namen', async () => {
    const { put, all } = setup();
    const series = await put('calendar_events', { ...event, title: 'Training', ...day('2026-12-01'), recurrence: 'FREQ=WEEKLY' });
    await put('calendar_event_changes', { ...event, event_id: series, cancelled: false, title: 'Turnier', original_on: '2026-12-29', ...day('2026-12-29') });
    const training = (await all('calendar')).find((e) => e.title === 'Training')!;
    expect(training.to).toContain('tag=2027-01-05');
  });
  it('beendete Serie zeigt ihren letzten Tag, eine ganz abgesagte fehlt', async () => {
    const { put, all } = setup();
    await put('calendar_events', { ...event, title: 'Kurs', ...day('2020-01-07'), recurrence: 'FREQ=WEEKLY;UNTIL=20200121' });
    const gone = await put('calendar_events', { ...event, title: 'Abgesagt', ...day('2026-12-01'), recurrence: 'FREQ=WEEKLY;UNTIL=20261201' });
    await put('calendar_event_changes', { ...event, event_id: gone, original_on: '2026-12-01', cancelled: true });
    const found = await all('calendar');
    expect(found.map((e) => [e.title, e.late])).toEqual([['Kurs', true]]);
    expect(found[0]!.to).toContain('tag=2020-01-21');
  });
});

describe('Vorrat', () => {
  it('Posten mit Lagerort; ein gelöschter Lagerort zählt als keiner', async () => {
    const { put, all } = setup();
    const cellar = await put('storage_locations', { name: 'Keller', sort_order: 1, icon: null });
    const gone = await put('storage_locations', { name: 'Regal', sort_order: 2, icon: null, ...DELETED });
    const rice = await put('items', { name: 'Reis', name_key: 'reis' });
    const stock = { item_id: rice, quantity: 500, unit: 'g', expires_on: null, note: null };
    const first = await put('pantry_stock', { ...stock, location_id: cellar });
    await put('pantry_stock', { ...stock, location_id: gone });
    await put('pantry_stock', { ...stock, location_id: cellar, ...DELETED });
    const found = await all('pantry');
    expect(found).toHaveLength(2);
    expect(found.find((e) => e.id === first)).toMatchObject({ title: 'Reis', detail: 'Keller', trailing: '500 g', to: `/vorrat?ort=${cellar}&posten=${first}` });
    expect(found.find((e) => e.id !== first)!.to).toContain('ort=ohne');
  });
});

describe('Notizen', () => {
  it('Text ohne Zeichen und Fotos, fremdes Privates nie', async () => {
    const { put, all, titles } = setup();
    const note = { tags: [], pinned: false, visibility: 'private', moved_to_private: false };
    await put('notes', { ...note, title: 'Packliste', body_md: '- [ ] **Zelt** einpacken', tags: ['Urlaub'] });
    await put('notes', { ...note, title: 'Fremd', body_md: 'Zelt', created_by: OTHER });
    await put('notes', { ...note, title: 'Weg', body_md: 'Zelt', ...DELETED });
    expect(await titles('notes')).toEqual(['Packliste']);
    const index = indexEntries(await all('notes'));
    expect(snippetOf(findHits(index, searchWords('zelt'))[0]!, searchWords('zelt'))!.text).toBe('Zelt einpacken');
    expect(findHits(index, searchWords('#urlaub'))).toHaveLength(1);
  });
});

describe('Finanzen', () => {
  const row = {
    kind: 'expense', category: null, once_on: null, ends_on: null, cancel_by: null, notes: null, visibility: 'household', moved_to_private: false,
    steps: [{ from: '2026-12-01', cents: 48000, every: 1 }],
  };
  it('fremdes Privates nie, und der Bereich fehlt Gästen ganz', async () => {
    const { put, titles } = setup();
    await put('finance_entries', { ...row, title: 'Miete' });
    await put('finance_entries', { ...row, title: 'Geheim', visibility: 'private', created_by: OTHER });
    await put('finance_entries', { ...row, title: 'Weg', ...DELETED });
    expect(await titles('finance')).toEqual(['Miete']);
    expect(modules.find((m) => m.id === 'finance')!.membersOnly).toBe(true);
  });
  it('zeigt bei verborgenen Beträgen weder Betrag noch Notiztext', async () => {
    const { put, all } = setup();
    await put('finance_entries', { ...row, title: 'Miete', notes: 'früher 450 Euro' });
    const look = async () => {
      const entries = await all('finance');
      const [hit] = findHits(indexEntries(entries), searchWords('früher'));
      return { amount: renderToStaticMarkup(entries[0]!.trailing as ReactElement), text: snippetOf(hit!, searchWords('früher'))!.text, detail: entries[0]!.detail };
    };
    const storage = (hidden: string) => vi.stubGlobal('localStorage', { getItem: () => hidden, setItem: () => undefined });
    storage('0');
    const open = await look();
    expect(open.amount).toContain('480');
    expect(open.text).toContain('450');
    storage('1');
    const hidden = await look();
    expect(hidden.amount).not.toContain('480');
    expect(hidden.text).toBeNull();
    expect(hidden.detail).not.toMatch(/€|Euro/);
  });
});
