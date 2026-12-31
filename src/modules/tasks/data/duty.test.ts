import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { HomebaseDB } from '@/shared/db/database';
import type { HouseholdMember } from '@/shared/household/households';
import { foundationTables } from '@/shared/household/tables';
import { addDays } from '@/shared/lib/days';
import { createSyncEngine } from '@/shared/sync/engine';
import { FakeServer } from '@/shared/sync/testing/fakeServer';
import type { SyncRow } from '@/shared/sync/types';
import { taskAddress } from '../api';
import { search, searchIn } from '../search';
import { calendarTasks } from './calendar';
import { mondayOf } from '@/shared/lib/days';
import { dutyOn, saveDuty, type DutyInput } from './duty';
import { formFromTask, hasMore, inputFromForm, toInput } from './form';
import { completeTask, createTask, EMPTY_TASK, updateTask, type TaskInput } from './repository';
import { dutySchema, tasksTables, type CategoryRow, type CompletionRow, type DutyRow, type TaskRow } from './tables';
import { cleaningWeek, inTab, openTasks, tileTasks, toTaskViews } from './views';

const HOME = '22222222-2222-4222-8222-222222222222';
const [A, B, C] = ['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'] as const;
const user = (membership: string) => membership.replace(/^......../, '11111111');
const ALL = new Set<string>([A, B, C]);
/** Montag, 2026-12-28; heute = Mittwoch, 2026-12-30 */
const TODAY = '2026-12-30';
const duty = (patch: Partial<DutyRow> = {}) => ({ id: HOME, household_id: HOME, active: true, members: [A, B, C], starts_on: '2026-12-28', deleted_at: null, ...patch }) as DutyRow;
const name = (id: string | null) => (id === null ? null : 'ABC'[[A, B, C].indexOf(id as typeof A)]);

const tables = [...foundationTables, ...tasksTables];
const dbs: HomebaseDB[] = [];
let counter = 0;
async function device(server = new FakeServer({ cleaning_duty: ['household_id', 'created_by', 'created_at'] }), me: string = A) {
  const db = new HomebaseDB(`duty-${++counter}`, tables);
  db.userId = user(me);
  dbs.push(db);
  for (const id of ALL)
    await db.rows('household_members').put({ id, household_id: HOME, user_id: user(id), role: 'member', display_name: name(id), updated_at: '2026-01-01T00:00:00.000Z', deleted_at: null } as SyncRow);
  const engine = createSyncEngine({ db, transport: server.transportFor(user(me)), tables, getHouseholdIds: () => [HOME] });
  return { db, engine, ctx: { userId: user(me), householdId: HOME } };
}
const stored = async (db: HomebaseDB) => (await db.rows('cleaning_duty').get(HOME)) as DutyRow;
afterEach(async () => {
  for (const db of dbs.splice(0)) {
    db.close();
    await db.delete();
  }
});

describe('Wochendienst: wer ist dran?', () => {
  it('wechselt nur montags, auch über Jahreswechsel und Zeitumstellung, vorwärts und rückwärts', () => {
    const week = (day: string) => name(dutyOn(duty(), day, ALL));
    expect(['2026-12-27', '2026-12-28', '2027-01-03', '2027-01-04', '2027-01-10', '2027-01-11', '2027-01-18'].map(week)).toEqual(['C', 'A', 'A', 'B', 'B', 'C', 'A']);
    for (const change of ['2027-03-28', '2027-10-31']) {
      // Beide Umstellungen liegen auf einem Sonntag
      expect(week(change)).toBe(week(addDays(change, -6)));
      expect(week(addDays(change, 1))).not.toBe(week(change));
    }
    expect(mondayOf('2027-01-01')).toBe('2026-12-28');
    expect(mondayOf('2026-12-28')).toBe('2026-12-28');
  });

  it('Ausgetretene und Gäste werden übersprungen, die Wochen der anderen bleiben', () => {
    const without = (active: string[]) => ['2026-12-28', '2027-01-04', '2027-01-11', '2027-01-18'].map((d) => name(dutyOn(duty(), d, new Set(active))));
    expect(without([A, C])).toEqual(['A', 'C', 'C', 'A']);
    expect(without([B])).toEqual(['B', 'B', 'B', 'B']);
    expect(without([])).toEqual([null, null, null, null]);
  });

  it('aus, gelöscht oder nie eingerichtet: niemand', () => {
    for (const row of [null, undefined, duty({ active: false }), duty({ deleted_at: '2026-12-29T00:00:00Z' })]) expect(dutyOn(row, TODAY, ALL)).toBeNull();
  });
});

const member = (id: string, patch: Partial<HouseholdMember> = {}) => ({ id, name: name(id), role: 'member', isMe: id === A, former: false, ...patch }) as HouseholdMember;
const people = [member(A), member(B), member(C)];
const bath = { id: '99999999-9999-4999-8999-999999999991', name: 'Bad', cleaning_area: true, deleted_at: null } as CategoryRow;
const money = { id: '99999999-9999-4999-8999-999999999992', name: 'Geld', cleaning_area: false, deleted_at: null } as CategoryRow;
const task = (patch: Partial<TaskRow>) =>
  ({ ...EMPTY_TASK, id: crypto.randomUUID(), household_id: HOME, created_by: user(A), created_at: '2026-01-01', deleted_at: null, moved_to_private: false, title: 'x', category_id: bath.id, ...patch }) as TaskRow;
const views = (rows: TaskRow[], row: DutyRow | null = duty(), members = people, completions: CompletionRow[] = []) =>
  toTaskViews(rows, completions, members, user(A), [bath, money], { duty: row, today: TODAY });
const who = (rows: TaskRow[], ...rest: [DutyRow?, HouseholdMember[]?]) => views(rows, ...rest).map((v) => [name(v.assignee?.id ?? null), v.onDuty, v.mine]);

describe('Wochendienst: für welche Aufgaben', () => {
  it('künftige gehören der Person ihrer Woche, Überfälliges und Undatiertes der jetzigen', () => {
    expect(who([task({ due_on: '2026-12-31' }), task({ due_on: '2027-01-05' }), task({ due_on: '2026-12-20' }), task({ due_on: null })])).toEqual([
      ['A', true, true],
      ['B', true, false],
      ['A', true, true],
      ['A', true, true],
    ]);
  });

  it('fest, reihum, privat und normale Aufgaben bleiben; eine ausgetretene feste Person zählt als niemand', () => {
    const rows = [
      task({ due_on: TODAY, assigned_to: C }),
      task({ due_on: TODAY, recurrence: 'FREQ=WEEKLY', rotation: [B, C], assigned_to: B }),
      task({ due_on: TODAY, visibility: 'private' }),
      task({ due_on: TODAY, category_id: money.id }),
      task({ due_on: TODAY, category_id: null }),
    ];
    expect(who(rows)).toEqual([
      ['C', false, false],
      ['B', false, false],
      [null, false, true],
      [null, false, false],
      [null, false, false],
    ]);
    expect(who([rows[0]!], duty(), [member(A), member(B), member(C, { former: true })])).toEqual([['A', true, true]]);
    expect(views(rows, duty({ active: false })).some((v) => v.onDuty)).toBe(false);
  });

  it('steht nie in der Aufgabe: Bearbeiten und Abhaken schreiben niemanden hinein', async () => {
    const { db, ctx } = await device();
    const input: TaskInput = { ...EMPTY_TASK, title: 'Bad putzen', due_on: TODAY, recurrence: 'FREQ=WEEKLY', repeat_mode: 'after_done' };
    const row = await createTask(db, ctx, input);
    const [view] = views([{ ...row, category_id: bath.id }]);
    expect(view).toMatchObject({ onDuty: true, assigned_to: null, assignee: { id: A } });
    const opened = toInput(view!, ALL);
    expect(opened.assigned_to).toBeNull();
    await updateTask(db, ctx, row.id, { ...inputFromForm(formFromTask(opened)), title: 'Bad' }, new Date(), inputFromForm(formFromTask(opened)));
    await completeTask(db, ctx, row.id, TODAY, new Date(2026, 11, 30, 9));
    expect(await db.rows('tasks').get(row.id)).toMatchObject({ title: 'Bad', assigned_to: null, due_on: '2027-01-06' });
    expect((await db.rows('task_completions').toArray())[0]).toMatchObject({ assigned_to: null, completed_by: A });
  });

  it('Kalender: die Vorschau zeigt jede Woche die nächste Person', () => {
    const open = openTasks(views([task({ due_on: TODAY, recurrence: 'FREQ=WEEKLY' })]));
    const entries = calendarTasks({ open, members: people, completions: [], duty: duty() }, TODAY, '2027-01-20', TODAY);
    expect(entries.map((e) => [e.day, e.task.assignee?.name, e.task.mine])).toEqual([
      ['2026-12-30', 'A', true],
      ['2027-01-06', 'B', false],
      ['2027-01-13', 'C', false],
      ['2027-01-20', 'A', true],
    ]);
  });
});

it('Diese Woche: bis Sonntag, mit fremden; gezählt wird nur meins und niemandes, nichts doppelt mit den Aufgaben', () => {
  const rows = [
    task({ title: 'alt', due_on: '2026-12-26' }),
    task({ title: 'heute', due_on: TODAY }),
    task({ title: 'fest', due_on: '2027-01-03', assigned_to: C }),
    task({ title: 'Montag', due_on: '2027-01-04' }),
    task({ title: 'irgendwann' }),
    task({ title: 'Miete', due_on: TODAY, category_id: money.id }),
  ];
  const open = openTasks(views(rows));
  const week = cleaningWeek(open, TODAY);
  expect([week.overdue, week.rest, week.mine].map((list) => list.map((t) => t.title))).toEqual([['alt'], ['heute', 'fest'], ['alt', 'heute']]);
  expect(tileTasks(inTab(open, 'todos'), TODAY).map((t) => t.title)).toEqual(['Miete']);
  expect(taskAddress(open[0]!)).toBe(`/putzplan?ansicht=bereiche&aufgabe=${open[0]!.id}`);
  expect(taskAddress(open[5]!)).toBe(`/aufgaben?ansicht=alle&aufgabe=${open[5]!.id}`);
});

it('Suche: jeder Bereich findet nur Seines', async () => {
  const { db, ctx } = await device();
  await db.rows('task_categories').put({ ...bath, household_id: HOME, sort_order: 1 } as unknown as SyncRow);
  await createTask(db, ctx, { ...EMPTY_TASK, title: 'Wanne', due_on: TODAY, category_id: bath.id });
  await createTask(db, ctx, { ...EMPTY_TASK, title: 'Steuer' });
  const look = { db, userId: ctx.userId, householdId: HOME, personal: false, today: TODAY };
  expect((await search(look)).map((e) => [e.title, e.to.split('&')[0]])).toEqual([['Steuer', '/aufgaben?ansicht=alle']]);
  expect((await searchIn('putzplan')(look)).map((e) => [e.title, e.to.split('&')[0]])).toEqual([['Wanne', '/putzplan?ansicht=bereiche']]);
});

describe('Wochendienst speichern', () => {
  const none: DutyInput = { active: false, members: [A, B, C], now: A };

  it('eine Zeile je Haushalt, die gewählte Person ist diese Woche dran; Unverändertes behält Zählung und Ausgetretene', async () => {
    const { db, ctx } = await device();
    await saveDuty(db, ctx, { active: true, members: [A, B, C], now: B }, none, TODAY);
    const row = await stored(db);
    expect(row).toMatchObject({ id: HOME, household_id: HOME, active: true, members: [A, B, C], starts_on: '2026-12-21' });
    expect(dutySchema.safeParse({ ...row, server_updated_at: 'x' }).success).toBe(true);
    expect(name(dutyOn(row, TODAY, ALL))).toBe('B');
    // C ist ausgetreten, im Blatt stehen nur A und B: nur aus- und wieder einschalten
    const shown = { active: true, members: [A, B], now: B };
    await saveDuty(db, ctx, { ...shown, active: false }, shown, '2027-02-01');
    expect(await stored(db)).toMatchObject({ active: false, members: [A, B, C], starts_on: '2026-12-21' });
    await saveDuty(db, ctx, { active: true, members: [B, A], now: A }, { ...shown, active: false }, TODAY);
    expect(name(dutyOn(await stored(db), TODAY, ALL))).toBe('A');
    expect(name(dutyOn(await stored(db), '2027-01-04', ALL))).toBe('B');
    await expect(saveDuty(db, ctx, { active: true, members: [A], now: A }, none, TODAY)).rejects.toThrow();
    // Zeigte das Blatt nur einen Vorschlag, gilt er auch ohne Änderung
    await saveDuty(db, ctx, { active: true, members: [A, C], now: A }, null, TODAY);
    expect(await stored(db)).toMatchObject({ members: [A, C], starts_on: '2026-12-28' });
  });

  it('zwei Geräte richten ihn offline ein: Die neuere Fassung gilt auf beiden, es bleibt eine Zeile', async () => {
    const server = new FakeServer({ cleaning_duty: ['household_id', 'created_by', 'created_at'] });
    const one = await device(server);
    const two = await device(server, B);
    await saveDuty(one.db, one.ctx, { active: true, members: [A, B], now: A }, none, TODAY, new Date(2026, 11, 30, 9));
    await saveDuty(two.db, two.ctx, { active: true, members: [B, C], now: C }, none, TODAY, new Date(2026, 11, 30, 10));
    for (const d of [two, one, two]) await d.engine.sync();
    for (const d of [one, two]) {
      expect(await d.db.rows('cleaning_duty').count()).toBe(1);
      expect(await stored(d.db)).toMatchObject({ members: [B, C] });
      expect(await d.db._outbox.count()).toBe(0);
    }
  });

  it('Gäste können ihn nicht ändern', async () => {
    const { db, ctx } = await device();
    await db.rows('household_members').update(A, { role: 'guest' });
    await expect(saveDuty(db, ctx, { active: true, members: [B, C], now: B }, none, TODAY)).rejects.toThrow();
    expect(await db.rows('cleaning_duty').count()).toBe(0);
  });
});

it('„Mehr“ ist offen, wenn dort etwas eingetragen ist', () => {
  const more = (patch: Partial<TaskInput>, cleaning = false) => hasMore(formFromTask({ ...EMPTY_TASK, title: 'x', due_on: TODAY, ...patch }), cleaning);
  expect([more({}), more({ recurrence: 'FREQ=WEEKLY' }), more({ recurrence: 'FREQ=WEEKLY', repeat_mode: 'after_done', category_id: bath.id }, true)]).toEqual([false, false, false]);
  for (const patch of [{ notes: 'x' }, { due_time: '18:00' }, { category_id: money.id }, { recurrence: 'FREQ=WEEKLY;INTERVAL=2' }, { recurrence: 'FREQ=WEEKLY;UNTIL=20270201' }, { recurrence: 'FREQ=WEEKLY', repeat_mode: 'after_done' as const }])
    expect(more(patch)).toBe(true);
  expect(more({ recurrence: 'FREQ=WEEKLY' }, true)).toBe(true);
});
