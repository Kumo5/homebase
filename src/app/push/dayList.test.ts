import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, type HomebaseDB } from '@/shared/db/database';
import { syncTables } from '../modules';
import { dayMessage, type HouseholdDay } from './day';
import { dayList, readDay, type DayRows } from './dayList';

const ME = 'ich';
const DAY = '2027-01-11'; // ein Montag
const ALL = { muted_kinds: [], muted_households: [] };
let db: HomebaseDB;
let n = 0;

const put = (table: string, household_id: string, more: object) =>
  db.rows(table).put({ id: `${table}-${++n}`, household_id, created_by: ME, created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z', deleted_at: null, server_updated_at: '', visibility: 'household', moved_to_private: false, ...more } as never);
const event = (h: string, title: string, more = {}) => put('calendar_events', h, { title, starts_on: DAY, ends_on: DAY, start_time: null, end_time: null, recurrence: null, participants: [], ...more });
const task = (h: string, title: string, more = {}) => put('tasks', h, { title, due_on: DAY, due_time: null, recurrence: null, repeat_mode: null, rotation: null, assigned_to: null, category_id: null, ...more });
const money = (h: string, title: string, cancel_by: string, more = {}) => put('finance_entries', h, { kind: 'expense', title, cancel_by, ends_on: null, steps: [], ...more });
const stock = async (h: string, name: string, expires_on: string) => {
  await put('items', h, { id: `item-${name}`, name });
  await put('pantry_stock', h, { item_id: `item-${name}`, expires_on });
};

beforeEach(async () => {
  db = openDatabase(`probe-${++n}`, syncTables);
  for (const [h, role] of [['a', 'owner'], ['b', 'guest']]) {
    await put('household_members', h!, { id: `m-${h}`, user_id: ME, role, display_name: 'Kim', account_deleted_at: null });
  }
  await put('household_members', 'a', { id: 'm-x', user_id: 'x', role: 'member', display_name: 'Alex', account_deleted_at: null });
  await put('task_categories', 'a', { id: 'bad', name: 'Bad', cleaning_area: true, sort_order: 1 });
  await event('a', 'Elternabend', { start_time: '18:30:00' });
  await event('b', 'Zahnarzt', { start_time: '09:00:00' });
  await event('a', 'Morgen', { starts_on: '2027-01-12', ends_on: '2027-01-12' });
  await task('a', 'Altglas', { due_on: '2027-01-03' });
  await task('a', 'Für Kim allein', { visibility: 'private' });
  await task('a', 'Für andere', { assigned_to: 'm-x' });
  await task('a', 'Bad putzen', { category_id: 'bad' });
  await put('cleaning_duty', 'a', { id: 'a', active: true, members: ['m-a'], starts_on: DAY });
  await put('meal_plan_entries', 'a', { recipe_id: null, title: 'Gemüsesuppe', planned_on: DAY, slot: 'dinner', cooked_at: null });
  await put('meal_plan_entries', 'a', { recipe_id: null, title: 'Schon gekocht', planned_on: DAY, slot: 'lunch', cooked_at: '2027-01-11T12:00:00Z' });
  await stock('a', 'Joghurt', DAY);
  await stock('b', 'Milch', '2027-01-14');
  await stock('a', 'Käse', '2027-01-13');
  await money('a', 'Handyvertrag', '2027-02-10');
  await money('a', 'Später', '2027-02-11');
  await money('a', 'Endet vorher', '2027-01-18', { ends_on: '2027-01-15' });
  await money('b', 'Nicht für Gäste', '2027-01-18');
});
afterEach(() => db.delete());

const read = () => Promise.all([readDay(db, ME, { id: 'a', role: 'owner' }, DAY), readDay(db, ME, { id: 'b', role: 'guest' }, DAY)]);
const titles = (list: ReturnType<typeof dayList>) => Object.fromEntries(list.map((s) => [s.kind, s.entries.map((e) => e.title)]));

describe('Dein Tag', () => {
  it('zeigt alles aus allen Haushalten, Gästen keine Finanzen', async () => {
    expect(titles(dayList(await read(), ME, DAY, ALL))).toEqual({
      calendar: ['Zahnarzt', 'Elternabend'],
      tasks: ['Altglas', 'Für Kim allein'],
      cleaning: ['Du hast Wochendienst', 'Bad putzen'],
      recipes: ['Gemüsesuppe'],
      pantry: ['Joghurt', 'Milch'],
      finance: ['Handyvertrag'],
    });
  });

  it('meint dasselbe wie die Meldung', async () => {
    const rows = await read();
    // So liefert es homebase.push_read
    const server = rows.map((h: DayRows): HouseholdDay => ({
      ...h,
      dishes: h.dishes.filter((d) => !d.cooked).map((d) => d.title),
      deadlines: h.finance.filter((f) => f.title === 'Handyvertrag').map((f) => ({ title: f.title, cancel_by: f.cancel_by! })),
    }));
    for (const { kind, entries } of dayList(rows, ME, DAY, ALL)) {
      const others = ['calendar', 'tasks', 'cleaning', 'recipes', 'pantry', 'finance'].filter((k) => k !== kind);
      const { body } = dayMessage(server, ME, DAY, others, true)!;
      const more = Number(/\+(\d+) weitere/.exec(body)?.[1] ?? 0);
      const named = entries.filter((e) => body.includes(e.title)).length;
      expect([kind, named + more]).toEqual([kind, entries.length]);
    }
  });

  it('lässt Abgeschaltetes weg und führt zum Eintrag in seinem Haushalt', async () => {
    const list = dayList(await read(), ME, DAY, { muted_kinds: ['finance', 'tasks'], muted_households: ['a'] });
    expect(titles(list)).toEqual({ calendar: ['Zahnarzt'], pantry: ['Milch'] });
    expect(list[0]!.entries[0]).toMatchObject({ householdId: 'b', lead: '09:00', to: expect.stringMatching(/^\/kalender\?termin=.+&tag=2027-01-11$/) });
  });
});
