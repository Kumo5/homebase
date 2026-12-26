import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { HomebaseDB } from '@/shared/db/database';
import { updateRow } from '@/shared/db/repository';
import type { HouseholdMember } from '@/shared/household/households';
import { foundationTables } from '@/shared/household/tables';
import { createSyncEngine } from '@/shared/sync/engine';
import { FakeServer, type EarlyGuard } from '@/shared/sync/testing/fakeServer';
import type { SyncRow } from '@/shared/sync/types';
import {
  completeTask,
  createTask,
  deleteTask,
  EMPTY_TASK,
  reopenTask,
  restoreTask,
  updateTask,
  type TaskInput,
} from './repository';
import { formErrors, formFromTask, inputFromForm, withCategory, withDate, withFrequency, withRhythm } from './form';
import { CATEGORY_PRESETS, createCategory, deleteCategory, ensureCategoryPresets, reorderCategories, restoreCategory } from './categories';
import { completionId, nextInRotation } from './due';
import { taskSchema, tasksTables, type CategoryRow, type CompletionRow, type TaskRow } from './tables';
import { assignableMembers, cleaningPlan, doneViews, earliestDue, searchTab, tabOf, validCategoryFilter, groupTasks, openTasks, tileAhead, tileTasks, toTaskViews } from './views';

const ME = '11111111-1111-4111-8111-111111111111';
const OTHER = '33333333-3333-4333-8333-333333333333';
const HOUSEHOLD = '22222222-2222-4222-8222-222222222222';
const MY_MEMBERSHIP = '44444444-4444-4444-8444-444444444444';
const OTHER_MEMBERSHIP = '55555555-5555-4555-8555-555555555555';
const tables = [...foundationTables, ...tasksTables];
const NOW = new Date(2026, 11, 22, 10, 0); // Dienstag
const later = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);

/** Wie homebase_private.tasks_guard in 0016/0017 (läuft vor dem Vergleich der Änderungszeit) */
const tasksGuard: EarlyGuard = (old, row, userId) => {
  const next: SyncRow = { ...privacyGuard(old, row, userId) };
  if (!next.recurrence) next.repeat_mode = null;
  else if (next.repeat_mode) next.recurrence = String(next.recurrence).replace(/;(BYDAY|BYMONTHDAY)=[^;]*/g, '');
  if (!next.recurrence || next.visibility === 'private') next.rotation = null;
  return next;
};
const privacyGuard: EarlyGuard = (old, row, userId) => {
  if (!old) {
    return row.moved_to_private
      ? { ...row, title: '–', notes: null, due_on: null, due_time: null, recurrence: null, assigned_to: null }
      : row;
  }
  if (
    old.moved_to_private ||
    (old.visibility === 'household' && row.visibility === 'private') ||
    (row.moved_to_private && old.created_by !== userId)
  ) {
    return { ...old, updated_at: row.updated_at };
  }
  if (row.moved_to_private) {
    return {
      ...old,
      moved_to_private: old.visibility === 'household',
      deleted_at: row.deleted_at,
      updated_at: row.updated_at > old.updated_at ? row.updated_at : old.updated_at,
    };
  }
  return row;
};

const dbs: HomebaseDB[] = [];
let counter = 0;

async function device(server: FakeServer, userId = ME) {
  const db = new HomebaseDB(`tasks-${++counter}`, tables);
  db.userId = userId;
  dbs.push(db);
  const engine = createSyncEngine({ db, transport: server.transportFor(userId), tables, getHouseholdIds: () => [HOUSEHOLD] });
  for (const [id, user] of [
    [MY_MEMBERSHIP, ME],
    [OTHER_MEMBERSHIP, OTHER],
  ] as const) {
    await db.rows('household_members').put({
      id,
      household_id: HOUSEHOLD,
      user_id: user,
      role: 'member',
      updated_at: '2026-01-01T00:00:00.000Z',
      deleted_at: null,
    } as SyncRow);
  }
  return { db, engine, ctx: { userId, householdId: HOUSEHOLD } };
}

const newServer = () => new FakeServer({ tasks: ['household_id', 'created_by', 'created_at'] }, {}, {}, { tasks: tasksGuard });
const input = (patch: Partial<TaskInput>): TaskInput => ({ ...EMPTY_TASK, title: 'Müll', ...patch });
const task = async (db: HomebaseDB, id: string) => (await db.rows('tasks').get(id)) as TaskRow;
const completions = async (db: HomebaseDB) => (await db.rows('task_completions').toArray()) as CompletionRow[];

afterEach(async () => {
  for (const db of dbs.splice(0)) {
    db.close();
    await db.delete();
  }
});

describe('Aufgaben: privat stellen', () => {
  it('die gemeinsame Zeile wird gelöscht und markiert, Neues steht nur in der privaten Kopie', async () => {
    const { db, ctx } = await device(newServer());
    const shared = await createTask(db, ctx, input({ notes: 'alt', assigned_to: OTHER_MEMBERSHIP }), NOW);
    const copy = await updateTask(db, ctx, shared.id, input({ title: 'Geheim', visibility: 'private', assigned_to: OTHER_MEMBERSHIP }), later(1));
    expect(copy.id).not.toBe(shared.id);
    expect(copy).toMatchObject({ title: 'Geheim', visibility: 'private', assigned_to: null, moved_to_private: false });
    const old = await task(db, shared.id);
    expect(old).toMatchObject({ title: 'Müll', notes: 'alt', visibility: 'household', moved_to_private: true });
    expect(old.deleted_at).not.toBeNull();
    // Endgültig: weder „Rückgängig“ noch Bearbeiten holt sie zurück
    expect(await restoreTask(db, shared.id)).toBeUndefined();
    await expect(updateTask(db, ctx, shared.id, input({ title: 'x' }))).rejects.toMatchObject({ textKey: 'tasks.error.gone' });
  });

  it('nur wer sie angelegt hat; sonst ändert sich nichts', async () => {
    const { db } = await device(newServer());
    const theirs = await createTask(db, { userId: OTHER, householdId: HOUSEHOLD }, input({}), NOW);
    await expect(
      updateTask(db, { userId: ME, householdId: HOUSEHOLD }, theirs.id, input({ visibility: 'private' })),
    ).rejects.toMatchObject({ textKey: 'tasks.error.notCreator' });
    expect((await task(db, theirs.id)).deleted_at).toBeNull();
    expect(await db.rows('tasks').count()).toBe(1);
  });

  it('PFLICHT: wartende Markierung überlebt den Download, auch gegen eine neuere Änderung der anderen', async () => {
    const server = newServer();
    const mine = await device(server);
    const theirs = await device(server, OTHER);
    const shared = await createTask(mine.db, mine.ctx, input({}), NOW);
    await mine.engine.sync();
    await theirs.engine.sync();

    // Ich stelle offline privat, danach ändert die andere Person dieselbe Aufgabe und ist zuerst auf dem Server
    const copy = await updateTask(mine.db, mine.ctx, shared.id, input({ title: 'Geheim', visibility: 'private' }), later(1));
    await updateTask(theirs.db, theirs.ctx, shared.id, input({ title: 'Müll rausbringen' }), later(5));
    await theirs.engine.sync();

    // Der Upload scheitert einmal (transient), der Download läuft trotzdem: genau hier ging die Markierung sonst verloren
    const real = server.transportFor(ME);
    let fail = true;
    const engine = createSyncEngine({
      db: mine.db,
      tables,
      getHouseholdIds: () => [HOUSEHOLD],
      transport: {
        ...real,
        upsert: async (table, rows) => {
          if (fail && table === 'tasks') throw new Error('Server kurz nicht erreichbar');
          return real.upsert(table, rows);
        },
      },
    });
    await engine.sync();
    expect(await task(mine.db, shared.id)).toMatchObject({ moved_to_private: true, title: 'Müll' });
    expect(await mine.db._outbox.get(['tasks', shared.id])).toBeDefined();

    fail = false;
    await engine.sync({ manual: true });
    expect(server.table('tasks').get(shared.id)).toMatchObject({ moved_to_private: true, title: 'Müll rausbringen' });
    expect(server.table('tasks').get(shared.id)?.deleted_at).not.toBeNull();
    expect(server.table('tasks').get(copy.id)).toMatchObject({ title: 'Geheim', visibility: 'private' });
    expect(await mine.db._outbox.count()).toBe(0);

    await theirs.engine.sync();
    expect((await task(theirs.db, shared.id)).deleted_at).not.toBeNull();
  });

  it('zwei eigene Geräte stellen dieselbe Aufgabe privat: nichts bleibt in der Warteschlange hängen', async () => {
    const server = newServer();
    const a = await device(server);
    const b = await device(server);
    const shared = await createTask(a.db, a.ctx, input({}), NOW);
    await a.engine.sync();
    await b.engine.sync();
    await updateTask(a.db, a.ctx, shared.id, input({ visibility: 'private' }), later(2));
    await updateTask(b.db, b.ctx, shared.id, input({ visibility: 'private' }), later(1));
    await a.engine.sync();
    await b.engine.sync();
    await b.engine.sync();
    expect(await b.db._outbox.count()).toBe(0);
    expect(await task(b.db, shared.id)).toMatchObject({ moved_to_private: true });
  });

  it('war sie nie auf dem Server, kommt ihr Inhalt dort auch nie an', async () => {
    const server = newServer();
    const { db, ctx, engine } = await device(server);
    const shared = await createTask(db, ctx, input({ title: 'Überraschung', notes: 'Geschenk' }), NOW);
    await updateTask(db, ctx, shared.id, input({ title: 'Überraschung', visibility: 'private' }), later(1));
    await engine.sync();
    expect(server.table('tasks').get(shared.id)).toMatchObject({ title: '–', notes: null, moved_to_private: true });
  });

  it('eine erledigte bleibt auch als private Kopie erledigt', async () => {
    const { db, ctx } = await device(newServer());
    const shared = await createTask(db, ctx, input({}), NOW);
    await completeTask(db, ctx, shared.id, null, NOW);
    const copy = await updateTask(db, ctx, shared.id, input({ visibility: 'private' }), later(1));
    expect((await db.rows('task_completions').get(completionId(copy.id, null)))?.deleted_at).toBeNull();
  });
});

describe('Aufgaben: abhaken', () => {
  it('einmalig: ein Erledigt-Eintrag, wieder öffnen nimmt ihn zurück', async () => {
    const { db, ctx } = await device(newServer());
    const row = await createTask(db, ctx, input({ due_on: '2026-12-22' }), NOW);
    expect(await completeTask(db, ctx, row.id, '2026-12-22', NOW)).toBe(true);
    expect(await completeTask(db, ctx, row.id, '2026-12-22', later(1))).toBe(false);
    const [done] = await completions(db);
    expect(done).toMatchObject({ task_id: row.id, due_on: null, completed_by: MY_MEMBERSHIP, deleted_at: null });
    await reopenTask(db, ctx, done!.id, later(2));
    expect((await completions(db))[0]!.deleted_at).not.toBeNull();
    // und noch einmal abhaken belebt denselben Eintrag
    await completeTask(db, ctx, row.id, '2026-12-22', later(3));
    expect(await completions(db)).toHaveLength(1);
    expect((await completions(db))[0]!.deleted_at).toBeNull();
  });

  it('wiederkehrend: rückt auf den nächsten Termin, ein Doppeltipp hakt nicht den nächsten mit ab', async () => {
    const { db, ctx } = await device(newServer());
    const row = await createTask(db, ctx, input({ due_on: '2026-12-15', recurrence: 'FREQ=WEEKLY;BYDAY=TU' }), NOW);
    await completeTask(db, ctx, row.id, '2026-12-15', NOW);
    expect((await task(db, row.id)).due_on).toBe('2026-12-29');
    expect(await completeTask(db, ctx, row.id, '2026-12-15', NOW)).toBe(false);
    expect((await task(db, row.id)).due_on).toBe('2026-12-29');
    await reopenTask(db, ctx, completionId(row.id, '2026-12-15'), later(1));
    expect((await task(db, row.id)).due_on).toBe('2026-12-15');
  });

  it('Notiz speichern, während jemand anderes abhakt: der neue Termin bleibt', async () => {
    const { db, ctx } = await device(newServer());
    const opened = input({ due_on: '2026-12-22', recurrence: 'FREQ=WEEKLY' });
    const row = await createTask(db, ctx, opened, NOW);
    await completeTask(db, ctx, row.id, '2026-12-22', NOW);
    await updateTask(db, ctx, row.id, { ...opened, notes: 'gelbe Tonne' }, later(1), opened);
    expect(await task(db, row.id)).toMatchObject({ notes: 'gelbe Tonne', due_on: '2026-12-29' });
    expect((await completions(db))[0]!.deleted_at).toBeNull();
  });

  it('Gerät mit altem Stand speichert eine Notiz nach dem Abhaken: die Aufgabe verschwindet nicht', async () => {
    const server = newServer();
    const a = await device(server);
    const b = await device(server, OTHER);
    const opened = input({ due_on: '2026-12-22', recurrence: 'FREQ=WEEKLY' });
    const row = await createTask(a.db, a.ctx, opened, NOW);
    await a.engine.sync();
    await b.engine.sync();
    await completeTask(a.db, a.ctx, row.id, '2026-12-22', later(1));
    await a.engine.sync();
    await updateTask(b.db, b.ctx, row.id, { ...opened, notes: 'gelbe Tonne' }, later(5), opened);
    await b.engine.sync();
    await a.engine.sync();
    expect((await task(a.db, row.id)).due_on).toBe('2026-12-22'); // der alte Termin steht wieder in der Zeile …
    for (const { db } of [a, b]) {
      const open = openTasks(toTaskViews([await task(db, row.id)], await completions(db), [], ME));
      expect(open.map((v) => v.due_on)).toEqual(['2026-12-29']); // … gezeigt und abgehakt wird der nächste
    }
    expect(await completeTask(a.db, a.ctx, row.id, '2026-12-22', later(6))).toBe(false);
    expect(await completeTask(a.db, a.ctx, row.id, '2026-12-29', later(6))).toBe(true);
    expect((await task(a.db, row.id)).due_on).toBe('2027-01-05');
  });

  it('wieder öffnen überspringt keinen früheren offenen Termin', async () => {
    const { db, ctx } = await device(newServer());
    const daily = { recurrence: 'FREQ=DAILY' };
    const row = await createTask(db, ctx, input({ ...daily, due_on: '2026-12-22' }), NOW);
    await completeTask(db, ctx, row.id, '2026-12-22', NOW);
    await completeTask(db, ctx, row.id, '2026-12-23', NOW);
    await updateTask(db, ctx, row.id, input({ ...daily, due_on: '2026-12-22' }), later(1));
    await reopenTask(db, ctx, completionId(row.id, '2026-12-23'), later(2));
    expect((await task(db, row.id)).due_on).toBe('2026-12-22');
  });

  it('überspringt schon vorab Abgehaktes', async () => {
    const { db, ctx } = await device(newServer());
    const daily = { recurrence: 'FREQ=DAILY' };
    const row = await createTask(db, ctx, input({ ...daily, due_on: '2026-12-22' }), NOW);
    await completeTask(db, ctx, row.id, '2026-12-22', NOW);
    await completeTask(db, ctx, row.id, '2026-12-23', NOW);
    await updateTask(db, ctx, row.id, input({ ...daily, due_on: '2026-12-22' }), later(1));
    await completeTask(db, ctx, row.id, '2026-12-22', later(2));
    expect((await task(db, row.id)).due_on).toBe('2026-12-24');
  });

  it('nur die Wiederholung geändert, während jemand abhakt: das Häkchen bleibt', async () => {
    const { db, ctx } = await device(newServer());
    const opened = input({ due_on: '2026-12-22', recurrence: 'FREQ=WEEKLY' });
    const row = await createTask(db, ctx, opened, NOW);
    await completeTask(db, ctx, row.id, '2026-12-22', NOW);
    await updateTask(db, ctx, row.id, { ...opened, recurrence: 'FREQ=WEEKLY;UNTIL=20270131' }, later(1), opened);
    expect((await task(db, row.id)).due_on).toBe('2026-12-29');
    expect((await completions(db))[0]!.deleted_at).toBeNull();
  });

  it('aus wiederkehrend wird einmalig: das neue Häkchen ist zurücknehmbar, das alte bleibt Verlauf', async () => {
    const { db, ctx } = await device(newServer());
    const row = await createTask(db, ctx, input({ due_on: '2026-12-22', recurrence: 'FREQ=WEEKLY' }), NOW);
    await completeTask(db, ctx, row.id, '2026-12-22', NOW);
    await updateTask(db, ctx, row.id, input({ due_on: '2026-12-29' }), later(1));
    await completeTask(db, ctx, row.id, '2026-12-29', later(2));
    const views = toTaskViews([await task(db, row.id)], await completions(db), [], ME);
    const list = doneViews(views, await completions(db), new Map(), MY_MEMBERSHIP);
    expect(list.map((d) => [d.completion.due_on, d.canReopen])).toEqual([[null, true], ['2026-12-22', false]]);
  });

  it('Speichern ohne Änderung schreibt nichts (Uhrzeit vom Server mit Sekunden)', async () => {
    const { db, ctx } = await device(newServer());
    const opened = input({ due_on: '2026-12-22', due_time: '18:30' });
    const row = await createTask(db, ctx, opened, NOW);
    await db.rows('tasks').update(row.id, { due_time: '18:30:00' });
    await db._outbox.clear();
    await updateTask(db, ctx, row.id, opened, later(1), opened);
    expect(await db._outbox.count()).toBe(0);
  });

  it('Formular: Der Wochentag folgt dem Datum, bis man selbst Tage wählt', () => {
    let form = withDate(formFromTask(input({ due_on: '2026-12-22' })), '');
    form = withFrequency(withDate(form, '2026-12-24'), 'WEEKLY', '2026-12-22');
    expect(form.byDay).toEqual(['TH']);
    expect(withDate({ ...form, byDay: ['MO'], daysChosen: true }, '2026-12-25').byDay).toEqual(['MO']);
  });

  it('letzter Termin einer endenden Wiederholung: bleibt erledigt', async () => {
    const { db, ctx } = await device(newServer());
    const row = await createTask(db, ctx, input({ due_on: '2026-12-22', recurrence: 'FREQ=WEEKLY;UNTIL=20261225' }), NOW);
    await completeTask(db, ctx, row.id, '2026-12-22', NOW);
    const views = toTaskViews([await task(db, row.id)], await completions(db), [], ME);
    expect(openTasks(views)).toHaveLength(0);
  });

  it('Termin von Hand zurück auf einen abgehakten gestellt: wieder offen', async () => {
    const { db, ctx } = await device(newServer());
    const values = { recurrence: 'FREQ=DAILY' };
    const row = await createTask(db, ctx, input({ ...values, due_on: '2026-12-22' }), NOW);
    await completeTask(db, ctx, row.id, '2026-12-22', NOW);
    await updateTask(db, ctx, row.id, input({ ...values, due_on: '2026-12-22' }), later(1));
    expect(openTasks(toTaskViews([await task(db, row.id)], await completions(db), [], ME))).toHaveLength(1);
  });

  it('zwei Geräte haken offline dasselbe ab: genau ein Eintrag', async () => {
    const server = newServer();
    const a = await device(server);
    const b = await device(server, OTHER);
    const row = await createTask(a.db, a.ctx, input({ due_on: '2026-12-22', recurrence: 'FREQ=WEEKLY' }), NOW);
    await a.engine.sync();
    await b.engine.sync();
    await completeTask(a.db, a.ctx, row.id, '2026-12-22', later(1));
    await completeTask(b.db, b.ctx, row.id, '2026-12-22', later(2));
    await a.engine.sync();
    await b.engine.sync();
    await a.engine.sync();
    expect(server.table('task_completions').size).toBe(1);
    expect((await task(a.db, row.id)).due_on).toBe('2026-12-29');
  });

  it('Gäste können weder anlegen noch abhaken', async () => {
    const { db, ctx } = await device(newServer());
    const row = await createTask(db, ctx, input({}), NOW);
    await db.rows('household_members').update(MY_MEMBERSHIP, { role: 'guest' });
    await expect(createTask(db, ctx, input({}))).rejects.toMatchObject({ textKey: 'guest.readOnly' });
    await expect(completeTask(db, ctx, row.id, null)).rejects.toMatchObject({ textKey: 'guest.readOnly' });
  });
});

describe('Aufgaben: Regeln und Ansichten', () => {
  it('ohne Datum keine Uhrzeit und keine Wiederholung; löschen lässt sich zurücknehmen', async () => {
    const { db, ctx } = await device(newServer());
    const row = await createTask(db, ctx, input({ title: '  Fenster   putzen ', due_time: '10:00', recurrence: 'FREQ=DAILY' }), NOW);
    expect(row).toMatchObject({ title: 'Fenster putzen', due_time: null, recurrence: null });
    await expect(createTask(db, ctx, input({ title: '  ' }))).rejects.toMatchObject({ textKey: 'validation.required' });
    await expect(createTask(db, ctx, input({ due_on: '2026-02-31' }))).rejects.toThrow();
    await deleteTask(db, ctx, row.id, later(1));
    await restoreTask(db, row.id, later(2));
    expect((await task(db, row.id)).deleted_at).toBeNull();
  });

  it('das lokale Schema lehnt dasselbe ab wie die Datenbank', async () => {
    const { db, ctx } = await device(newServer());
    const row = { ...(await createTask(db, ctx, input({ due_on: '2026-12-22' }), NOW)), server_updated_at: 'x' };
    const ok = (patch: object) => taskSchema.safeParse({ ...row, ...patch }).success;
    expect(ok({ due_time: '18:30:00' })).toBe(true);
    expect(ok({ title: '😀'.repeat(200) })).toBe(true);
    expect(ok({ title: 'x'.repeat(201) })).toBe(false);
    expect(ok({ due_on: null, due_time: '18:30' })).toBe(false);
    expect(ok({ visibility: 'private', assigned_to: MY_MEMBERSHIP })).toBe(false);
    expect(ok({ moved_to_private: true })).toBe(false);
    expect(ok({ moved_to_private: true, deleted_at: 'x' })).toBe(true);
    expect(ok({ moved_to_private: true, deleted_at: 'x', visibility: 'private' })).toBe(false);
  });

  const member = (id: string, patch: Partial<HouseholdMember> = {}): HouseholdMember => ({
    id, role: 'member', former: false, name: 'Alex', isMe: false, nameMissing: false, ...patch,
  });

  it('Gruppen, Kachel (meine + nicht zugeteilte), Ausgetretene und Gäste zählen als niemand', async () => {
    const { db, ctx } = await device(newServer());
    const make = (patch: Partial<TaskInput>) => createTask(db, ctx, input(patch), NOW);
    await make({ title: 'überfällig', due_on: '2026-12-20', assigned_to: MY_MEMBERSHIP });
    await make({ title: 'spät', due_on: '2026-12-22', due_time: '18:00' });
    await make({ title: 'früh', due_on: '2026-12-22', due_time: '08:00', visibility: 'private' });
    await make({ title: 'fremd', due_on: '2026-12-22', assigned_to: OTHER_MEMBERSHIP });
    await make({ title: 'morgen', due_on: '2026-12-23' });
    await make({ title: 'irgendwann' });
    const rows = (await db.rows('tasks').toArray()) as TaskRow[];
    const members = [member(MY_MEMBERSHIP, { isMe: true }), member(OTHER_MEMBERSHIP)];
    const views = toTaskViews(rows, [], members, ME);
    expect(groupTasks(views, 'heute', '2026-12-22').map((g) => [g.key, g.tasks.map((t) => t.title)])).toEqual([
      ['overdue', ['überfällig']],
      ['today', ['früh', 'spät', 'fremd']],
    ]);
    expect(groupTasks(views, 'alle', '2026-12-22').map((g) => g.key)).toEqual(['overdue', 'today', 'tomorrow', 'undated']);
    expect(tileTasks(views, '2026-12-22').map((t) => t.title)).toEqual(['überfällig', 'früh', 'spät']);
    await make({ title: 'fremd morgen', due_on: '2026-12-23', assigned_to: OTHER_MEMBERSHIP });
    await make({ title: 'in 8 Tagen', due_on: '2026-12-30' });
    const all = toTaskViews((await db.rows('tasks').toArray()) as TaskRow[], [], members, ME);
    const titles = (large: boolean) => Object.values(tileAhead(all, '2026-12-22', large)).map((list) => list.map((t) => t.title));
    expect(titles(false)).toEqual([['morgen'], [], []]);
    expect(titles(true)).toEqual([['morgen'], [], ['irgendwann']]);
    // Putzaufgaben stehen in Groß nur im Putzplan, auch spätere
    const bath = { cleaning_area: true, name: 'Bad' } as CategoryRow;
    const cleaning = all.map((t) => ({ ...t, category: bath }));
    expect(Object.values(tileAhead(cleaning, '2026-12-22', true)).map((l) => l.map((t) => t.title))).toEqual([[], ['morgen', 'in 8 Tagen', 'irgendwann'], []]);

    const withGuest = [members[0]!, member(OTHER_MEMBERSHIP, { role: 'guest' })];
    expect(assignableMembers(withGuest)).toHaveLength(1);
    expect(tileTasks(toTaskViews(rows, [], withGuest, ME), '2026-12-22').map((t) => t.title)).toContain('fremd');
    // zweite Sicherung: fremde private Zeile (käme nie vom Server) wird nicht gezeigt
    expect(toTaskViews(rows, [], members, OTHER).map((t) => t.title)).not.toContain('früh');
  });

  it('Erledigt: Neuestes zuerst, nur das jüngste Häkchen einer Aufgabe ist zurücknehmbar', async () => {
    const { db, ctx } = await device(newServer());
    const row = await createTask(db, ctx, input({ due_on: '2026-12-21', recurrence: 'FREQ=DAILY' }), NOW);
    await completeTask(db, ctx, row.id, '2026-12-21', NOW);
    await updateRow(db, 'tasks', row.id, { due_on: '2026-12-23' });
    await completeTask(db, ctx, row.id, '2026-12-23', later(60 * 24));
    const list = doneViews(toTaskViews([await task(db, row.id)], await completions(db), [], ME), await completions(db), new Map([[MY_MEMBERSHIP, 'Kim']]), MY_MEMBERSHIP);
    expect(list.map((d) => [d.completion.due_on, d.canReopen, d.by, d.byMe])).toEqual([
      ['2026-12-23', true, 'Kim', true],
      ['2026-12-21', false, 'Kim', true],
    ]);
  });
});

it('Export: Privates (samt Erledigt-Einträgen) nur auf Wunsch', async () => {
  const { buildExport, hasPrivateRows } = await import('@/shared/db/exportData');
  const { db, ctx } = await device(newServer());
  await createTask(db, ctx, input({ title: 'gemeinsam' }), NOW);
  expect(await hasPrivateRows(db, tables, HOUSEHOLD)).toBe(false);
  const secret = await createTask(db, ctx, input({ title: 'geheim', visibility: 'private' }), NOW);
  await completeTask(db, ctx, secret.id, null, NOW);
  expect(await hasPrivateRows(db, tables, HOUSEHOLD)).toBe(true);
  const plain = await buildExport(db, tables, HOUSEHOLD, ME);
  expect(plain.tables.tasks!.map((r) => r.title)).toEqual(['gemeinsam']);
  expect(plain.tables.task_completions).toEqual([]);
  const full = await buildExport(db, tables, HOUSEHOLD, ME, NOW, { includePrivate: true });
  expect(full.tables.tasks).toHaveLength(2);
  expect(full.tables.task_completions).toHaveLength(1);
});

// ------------------------------------------------------------------------------------------------ Phase 5b (0017)

const WEEKLY_AFTER = { due_on: '2026-12-22', recurrence: 'FREQ=WEEKLY', repeat_mode: 'after_done' } as const;
const TURNS = [MY_MEMBERSHIP, OTHER_MEMBERSHIP];
const people = (...guests: string[]): HouseholdMember[] =>
  TURNS.map((id) => ({
    id,
    role: guests.includes(id) ? 'guest' : 'member',
    former: false,
    name: id === MY_MEMBERSHIP ? 'Kim' : 'Alex',
    isMe: id === MY_MEMBERSHIP,
    nameMissing: false,
  }));

describe('Putzplan: ab Erledigung', () => {
  it('der Abstand zählt ab dem Tag des Abhakens, auch bei Überfälligem', async () => {
    const { db, ctx } = await device(newServer());
    const row = await createTask(db, ctx, input({ ...WEEKLY_AFTER, due_on: '2026-12-17' }), NOW);
    await completeTask(db, ctx, row.id, '2026-12-17', NOW);
    expect((await task(db, row.id)).due_on).toBe('2026-12-29');
  });

  it('früher erledigt: der nächste Termin liegt immer nach dem abgehakten', async () => {
    const { db, ctx } = await device(newServer());
    const row = await createTask(db, ctx, input({ ...WEEKLY_AFTER, due_on: '2027-01-10' }), NOW);
    await completeTask(db, ctx, row.id, '2027-01-10', NOW);
    expect((await task(db, row.id)).due_on).toBe('2027-01-11');
  });

  it('endet mit UNTIL; wieder öffnen holt den Termin zurück', async () => {
    const { db, ctx } = await device(newServer());
    const row = await createTask(db, ctx, input({ ...WEEKLY_AFTER, recurrence: 'FREQ=WEEKLY;UNTIL=20270101' }), NOW);
    await completeTask(db, ctx, row.id, '2026-12-22', NOW);
    await completeTask(db, ctx, row.id, '2026-12-29', later(7 * 24 * 60));
    expect(openTasks(toTaskViews([await task(db, row.id)], await completions(db), [], ME))).toHaveLength(0);
    await reopenTask(db, ctx, completionId(row.id, '2026-12-29'), later(7 * 24 * 60 + 1));
    const [open] = openTasks(toTaskViews([await task(db, row.id)], await completions(db), [], ME));
    expect(open?.due_on).toBe('2026-12-29');
  });

  it('feste Tage fallen weg, wie auf dem Server', async () => {
    const { db, ctx } = await device(newServer());
    const row = await createTask(db, ctx, input({ ...WEEKLY_AFTER, recurrence: 'FREQ=WEEKLY;INTERVAL=2;BYDAY=TU,FR;UNTIL=20301231' }), NOW);
    expect(row.recurrence).toBe('FREQ=WEEKLY;INTERVAL=2;UNTIL=20301231');
    const once = await createTask(db, ctx, input({ repeat_mode: 'after_done', rotation: TURNS }), NOW);
    expect(once).toMatchObject({ repeat_mode: null, rotation: null });
  });
});

describe('Putzplan: reihum', () => {
  it('überspringt, wer nicht mehr dabei oder nur Gast ist', () => {
    const active = (...ids: string[]) => new Set(ids);
    expect(nextInRotation(['a', 'b', 'c'], 'a', active('a', 'b', 'c'))).toBe('b');
    expect(nextInRotation(['a', 'b', 'c'], 'c', active('a', 'b', 'c'))).toBe('a');
    expect(nextInRotation(['a', 'b', 'c'], 'a', active('a', 'c'))).toBe('c');
    expect(nextInRotation(['a', 'b', 'c'], 'a', active('a'))).toBe('a');
    expect(nextInRotation(['a', 'b', 'c'], 'x', active('b', 'c'))).toBe('b');
    expect(nextInRotation(['a', 'b'], 'a', active())).toBeNull();
  });

  it('nach dem Abhaken ist die nächste Person dran; Einspringen zählt für die eingeteilte', async () => {
    const { db, ctx } = await device(newServer());
    const row = await createTask(db, ctx, input({ ...WEEKLY_AFTER, rotation: TURNS, assigned_to: OTHER_MEMBERSHIP }), NOW);
    // Alex ist dran, aber ich mache es: danach bin ich dran, nicht wieder Alex
    await completeTask(db, ctx, row.id, '2026-12-22', NOW);
    expect(await task(db, row.id)).toMatchObject({ due_on: '2026-12-29', assigned_to: MY_MEMBERSHIP });
    const done = await completions(db);
    expect(done[0]).toMatchObject({ completed_by: MY_MEMBERSHIP, assigned_to: OTHER_MEMBERSHIP });
    const views = toTaskViews([await task(db, row.id)], done, people(), ME);
    expect(views[0]).toMatchObject({ mine: true, assignee: { name: 'Kim' }, nextUp: { name: 'Alex' } });
    expect(doneViews(views, done, new Map([[OTHER_MEMBERSHIP, 'Alex']]), MY_MEMBERSHIP)[0]!.insteadOf).toBe('Alex');

    await reopenTask(db, ctx, done[0]!.id, later(1));
    expect(await task(db, row.id)).toMatchObject({ due_on: '2026-12-22', assigned_to: OTHER_MEMBERSHIP });
  });

  it('alter Stand + Notiz ändern: Termin UND Person bleiben richtig, überall gleich', async () => {
    const server = newServer();
    const a = await device(server);
    const b = await device(server, OTHER);
    const opened = input({ ...WEEKLY_AFTER, rotation: TURNS, assigned_to: MY_MEMBERSHIP });
    const row = await createTask(a.db, a.ctx, opened, NOW);
    await a.engine.sync();
    await b.engine.sync();
    await completeTask(a.db, a.ctx, row.id, '2026-12-22', later(1));
    await a.engine.sync();
    // B kennt das Häkchen noch nicht und speichert nur eine Notiz: Die Zeile zeigt wieder den alten Termin und mich
    await updateTask(b.db, b.ctx, row.id, { ...opened, notes: 'Essig' }, later(5), opened);
    await b.engine.sync();
    await a.engine.sync();
    expect(await task(a.db, row.id)).toMatchObject({ due_on: '2026-12-22', assigned_to: MY_MEMBERSHIP });
    for (const { db } of [a, b]) {
      const [view] = toTaskViews([await task(db, row.id)], await completions(db), people(), ME);
      expect(view).toMatchObject({ due_on: '2026-12-29', assigned_to: OTHER_MEMBERSHIP, mine: false });
      expect(tileTasks([view!], '2026-12-29')).toHaveLength(0);
    }
    // Wer danach irgendetwas speichert, schreibt beides zusammen fest
    const shown = input({ ...opened, due_on: '2026-12-29', assigned_to: OTHER_MEMBERSHIP, notes: 'Essig' });
    await updateTask(a.db, a.ctx, row.id, { ...shown, title: 'Bad' }, later(6), shown);
    expect(await task(a.db, row.id)).toMatchObject({ title: 'Bad', due_on: '2026-12-29', assigned_to: OTHER_MEMBERSHIP });
    await completeTask(a.db, a.ctx, row.id, '2026-12-29', later(7));
    expect((await task(a.db, row.id)).assigned_to).toBe(MY_MEMBERSHIP);
  });

  it('wird die Person Gast, ist die nächste dran; privat gestellt gibt es keine Runde mehr', async () => {
    const { db, ctx } = await device(newServer());
    const row = await createTask(db, ctx, input({ ...WEEKLY_AFTER, rotation: TURNS, assigned_to: OTHER_MEMBERSHIP }), NOW);
    const [view] = toTaskViews([row], [], people(OTHER_MEMBERSHIP), ME);
    expect(view).toMatchObject({ assigned_to: MY_MEMBERSHIP, nextUp: null });
    const copy = await updateTask(db, ctx, row.id, input({ ...WEEKLY_AFTER, visibility: 'private', rotation: TURNS }), later(1));
    expect(copy).toMatchObject({ rotation: null, assigned_to: null, repeat_mode: 'after_done' });
  });

  it('zuständig ist immer jemand aus der Runde', async () => {
    const { db, ctx } = await device(newServer());
    const row = await createTask(db, ctx, input({ ...WEEKLY_AFTER, rotation: [OTHER_MEMBERSHIP, MY_MEMBERSHIP, OTHER_MEMBERSHIP] }), NOW);
    expect(row).toMatchObject({ rotation: [OTHER_MEMBERSHIP, MY_MEMBERSHIP], assigned_to: OTHER_MEMBERSHIP });
  });
});

describe('Formular: Wiederholungen ohne erzwungenes Datum', () => {
  const TODAY = '2026-12-22'; // Dienstag
  const fresh = (patch: Partial<TaskInput> = {}) => formFromTask(input(patch), true);

  it('täglich: heute; zurück auf einmalig verschwindet das Datum wieder', () => {
    const daily = withFrequency(fresh(), 'DAILY', TODAY);
    expect(daily.dueOn).toBe(TODAY);
    expect(withFrequency(daily, '', TODAY).dueOn).toBe('');
    // In „Heute“ war heute schon vorbelegt: das bleibt
    expect(withFrequency(withFrequency(fresh({ due_on: TODAY }), 'WEEKLY', TODAY), '', TODAY).dueOn).toBe(TODAY);
  });

  it('wöchentlich: der nächste gewählte Wochentag, wandert mit den Tagen', () => {
    let form = withFrequency(fresh(), 'WEEKLY', TODAY);
    expect(form).toMatchObject({ byDay: ['TU'], dueOn: TODAY });
    form = withRhythm(form, { byDay: ['MO', 'FR'], daysChosen: true }, TODAY);
    expect(form.dueOn).toBe('2026-12-25');
    form = withRhythm(form, { byDay: ['MO'] }, TODAY);
    expect(form.dueOn).toBe('2026-12-28');
    expect(inputFromForm(form).recurrence).toBe('FREQ=WEEKLY;BYDAY=MO');
  });

  it('monatlich und jährlich: aus Tag und Monat, der 31. bleibt gemerkt', () => {
    let form = withRhythm(withFrequency(fresh(), 'MONTHLY', TODAY), { monthDay: 5 }, TODAY);
    expect(form.dueOn).toBe('2027-01-05');
    form = withRhythm(form, { monthDay: 31 }, '2027-02-03');
    expect(form.dueOn).toBe('2027-02-28');
    expect(inputFromForm(form).recurrence).toBe('FREQ=MONTHLY;BYMONTHDAY=31');
    form = withRhythm(withFrequency(fresh(), 'YEARLY', TODAY), { month: 2, monthDay: 31 }, TODAY);
    expect(form).toMatchObject({ monthDay: 29, dueOn: '2027-02-28' });
  });

  it('selbst gewähltes Datum bleibt, solange es passt', () => {
    let form = withFrequency(withDate(fresh(), '2027-01-07'), 'WEEKLY', TODAY); // Donnerstag
    expect(form).toMatchObject({ dueOn: '2027-01-07', byDay: ['TH'] });
    form = withRhythm(form, { byDay: ['TH', 'MO'], daysChosen: true }, TODAY);
    expect(form.dueOn).toBe('2027-01-07');
    expect(withRhythm(form, { byDay: ['MO'] }, TODAY).dueOn).toBe('2026-12-28');
    expect(withFrequency(form, '', TODAY).dueOn).toBe('2027-01-07');
  });

  it('Putzplan-Kategorie belegt „ab Erledigung“ vor, bis man selbst wählt', () => {
    let form = withFrequency(withCategory(fresh(), 'bad', true, TODAY), 'WEEKLY', TODAY);
    expect(inputFromForm(form)).toMatchObject({ repeat_mode: 'after_done', recurrence: 'FREQ=WEEKLY', due_on: TODAY });
    expect(withCategory(form, 'geld', false, TODAY).afterDone).toBe(false);
    // Tage gibt es nur im festen Rhythmus, dann geht repeat_mode ausdrücklich als null hoch
    form = withRhythm(form, { afterDone: false, modeChosen: true }, TODAY);
    form = withRhythm(form, { byDay: ['FR'], daysChosen: true }, TODAY);
    expect(inputFromForm(form)).toMatchObject({ repeat_mode: null, recurrence: 'FREQ=WEEKLY;BYDAY=FR' });
    expect(withCategory(form, 'bad', true, TODAY).afterDone).toBe(false);
    // Bestehende wiederkehrende Aufgabe: Kategorie ändern lässt den Rhythmus in Ruhe
    expect(withCategory(formFromTask(input({ due_on: TODAY, recurrence: 'FREQ=WEEKLY' })), 'bad', true, TODAY).afterDone).toBe(false);
  });

  it('öffnen und speichern ändert nichts, auch nicht am gemerkten 31. oder am Rhythmus', async () => {
    const { db, ctx } = await device(newServer());
    for (const patch of [
      { due_on: '2027-02-28', recurrence: 'FREQ=MONTHLY;BYMONTHDAY=31' },
      { due_on: '2026-12-22', recurrence: 'FREQ=WEEKLY' },
      { due_on: '2027-02-28', recurrence: 'FREQ=YEARLY;INTERVAL=2;BYMONTHDAY=29' },
      { ...WEEKLY_AFTER, rotation: TURNS, assigned_to: OTHER_MEMBERSHIP },
    ]) {
      const row = await createTask(db, ctx, input(patch), NOW);
      await db._outbox.clear();
      const opened = inputFromForm(formFromTask(input(patch)));
      await updateTask(db, ctx, row.id, inputFromForm(formFromTask(input(patch))), later(1), opened);
      expect(await db._outbox.count()).toBe(0);
    }
  });

  it('reihum braucht zwei Personen', () => {
    const form = { ...withFrequency(fresh(), 'DAILY', TODAY), title: 'x', rotating: true, rotation: [MY_MEMBERSHIP] };
    expect(formErrors(form)).toEqual({ rotation: true });
    expect(formErrors({ ...form, onlyMe: true })).toEqual({});
  });
});

describe('Kategorien', () => {
  const rows = async (db: HomebaseDB) => (await db.rows('task_categories').toArray()) as CategoryRow[];

  it('Vorlagen: zwei Geräte legen sie offline an, es bleibt ein Satz; Gelöschtes kommt nicht wieder', async () => {
    const server = newServer();
    const a = await device(server);
    const b = await device(server, OTHER);
    expect(await ensureCategoryPresets(a.db, a.ctx, NOW)).toBe(true);
    await a.engine.sync();
    const bad = (await rows(a.db)).find((c) => c.name === 'Bad')!;
    await deleteCategory(a.db, bad.id, later(1));
    await a.engine.sync();
    expect(await ensureCategoryPresets(b.db, b.ctx, later(2))).toBe(true);
    await b.engine.sync();
    await b.engine.sync();
    expect(server.table('task_categories').size).toBe(CATEGORY_PRESETS.length);
    expect((await rows(b.db)).find((c) => c.id === bad.id)!.deleted_at).not.toBeNull();
    for (const c of await rows(a.db)) await deleteCategory(a.db, c.id, later(3));
    expect(await ensureCategoryPresets(a.db, a.ctx, later(4))).toBe(false);
  });

  it('Gäste legen nichts an', async () => {
    const { db, ctx } = await device(newServer());
    await db.rows('household_members').update(MY_MEMBERSHIP, { role: 'guest' });
    await expect(ensureCategoryPresets(db, ctx)).rejects.toMatchObject({ textKey: 'guest.readOnly' });
    expect(await rows(db)).toHaveLength(0);
  });

  it('gelöschte Kategorie: Aufgabe steht unter „ohne“, Rückgängig stellt alles her; Speichern verliert sie nicht', async () => {
    const { db, ctx } = await device(newServer());
    const cat = await createCategory(db, ctx, { name: '  garten ', icon: 'sprout', color: 'gruen', cleaning_area: true }, NOW);
    expect(cat.name).toBe('Garten');
    const row = await createTask(db, ctx, input({ category_id: cat.id }), NOW);
    const view = async () => {
      const active = (await rows(db)).filter((c) => !c.deleted_at);
      return { active, view: toTaskViews([await task(db, row.id)], [], people(), ME, active)[0]! };
    };
    expect((await view()).view.category?.name).toBe('Garten');
    await deleteCategory(db, cat.id, later(1));
    const gone = await view();
    expect(gone.view.category).toBeNull();
    expect(validCategoryFilter(cat.id, gone.active)).toBeNull();
    expect(validCategoryFilter('ohne', gone.active)).toBe('ohne');
    // Das Blatt zeigt „Ohne Kategorie“; wer nur den Titel ändert, wirft die Zuordnung trotzdem nicht weg
    await updateTask(db, ctx, row.id, input({ title: 'Hecke' }), later(2), input({}));
    await restoreCategory(db, cat.id, later(3));
    expect((await view()).view.category?.name).toBe('Garten');
  });

  it('Putzplan: je Bereich, Dringendes zuerst, mit letztem Häkchen; neue Reihenfolge', async () => {
    const { db, ctx } = await device(newServer());
    const make = (name: string, cleaning: boolean) => createCategory(db, ctx, { name, icon: null, color: 'blau', cleaning_area: cleaning }, NOW);
    const bad = await make('Bad', true);
    const flur = await make('Flur', true);
    const geld = await make('Geld', false);
    const row = await createTask(db, ctx, input({ ...WEEKLY_AFTER, title: 'Wanne', category_id: bad.id }), NOW);
    await createTask(db, ctx, input({ title: 'WC', due_on: '2026-12-20', category_id: bad.id }), NOW);
    await createTask(db, ctx, input({ title: 'Miete', category_id: geld.id }), NOW);
    await completeTask(db, ctx, row.id, '2026-12-22', NOW);
    await reorderCategories(db, HOUSEHOLD, [flur.id, bad.id, geld.id], later(1));
    const cats = (await rows(db)).sort((x, y) => x.sort_order - y.sort_order);
    const views = toTaskViews((await db.rows('tasks').toArray()) as TaskRow[], await completions(db), people(), ME, cats);
    const plan = cleaningPlan(openTasks(views), await completions(db), cats);
    expect(plan.map((p) => [p.area.name, p.tasks.map((x) => [x.task.title, Boolean(x.last)])])).toEqual([
      ['Flur', []],
      ['Bad', [['WC', false], ['Wanne', true]]],
    ]);
  });
});

it('Zeilen von vor 0017 (ohne die neuen Felder) bleiben gültig und bearbeitbar', async () => {
  const { db, ctx } = await device(newServer());
  const row = await createTask(db, ctx, input({ due_on: '2026-12-22', recurrence: 'FREQ=WEEKLY' }), NOW);
  const { category_id: _c, repeat_mode: _m, rotation: _r, ...old } = await task(db, row.id);
  await db.rows('tasks').put(old as SyncRow);
  expect(taskSchema.safeParse({ ...old, server_updated_at: 'x' }).success).toBe(true);
  await db._outbox.clear();
  const opened = input({ due_on: '2026-12-22', recurrence: 'FREQ=WEEKLY' });
  await updateTask(db, ctx, row.id, opened, later(1), opened);
  expect(await db._outbox.count()).toBe(0);
  await completeTask(db, ctx, row.id, '2026-12-22', later(2));
  expect((await task(db, row.id)).due_on).toBe('2026-12-29');
});

describe('Nachbesserungen nach der Prüfung (5b)', () => {
  const TODAY = '2026-12-22';

  it('Rhythmus ändern nimmt kein Häkchen weg und zeigt gleich den richtigen Termin', async () => {
    for (const [start, change, expected] of [
      [{ recurrence: 'FREQ=DAILY' }, 'WEEKLY', '2026-12-29'],
      [{ recurrence: 'FREQ=MONTHLY;BYMONTHDAY=22' }, 5, '2027-01-22'],
    ] as const) {
      const { db, ctx } = await device(newServer());
      const row = await createTask(db, ctx, input({ due_on: TODAY, ...start }), NOW);
      await completeTask(db, ctx, row.id, TODAY, NOW);
      const now = await task(db, row.id);
      const opened = input({ due_on: now.due_on, ...start });
      const earliest = earliestDue(now, await completions(db), TODAY);
      expect(earliest).toBe('2026-12-23');
      let form = formFromTask(opened);
      if (change === 'WEEKLY') form = withRhythm(withFrequency(form, 'WEEKLY', earliest), { byDay: ['TU'], daysChosen: true }, earliest);
      else form = withRhythm(withRhythm(form, { monthDay: change }, earliest), { monthDay: 22 }, earliest);
      expect(form.dueOn).toBe(expected);
      await updateTask(db, ctx, row.id, inputFromForm(form), later(1), opened, form.dateAuto);
      expect((await completions(db)).filter((c) => !c.deleted_at)).toHaveLength(1);
      expect((await task(db, row.id)).due_on).toBe(expected);
    }
  });

  it('inzwischen anderswo abgehakt: errechneter Termin rückt weiter, die gewählte Person bleibt; von Hand öffnet wieder', async () => {
    const { db, ctx } = await device(newServer());
    const opened = input({ due_on: '2026-12-21', recurrence: 'FREQ=WEEKLY', rotation: TURNS, assigned_to: MY_MEMBERSHIP });
    const row = await createTask(db, ctx, { ...opened, due_on: TODAY }, NOW);
    await completeTask(db, ctx, row.id, TODAY, NOW);
    const auto = { ...opened, due_on: TODAY, recurrence: 'FREQ=WEEKLY;BYDAY=TU' };
    await updateTask(db, ctx, row.id, auto, later(1), opened, true);
    expect(await task(db, row.id)).toMatchObject({ due_on: '2026-12-29', assigned_to: OTHER_MEMBERSHIP });
    await updateTask(db, ctx, row.id, auto, later(2), { ...auto, due_on: '2026-12-29' });
    expect((await completions(db)).filter((c) => !c.deleted_at)).toHaveLength(0);
    expect((await task(db, row.id)).due_on).toBe(TODAY);
  });

  it('Runde mit nur noch einer aktiven Person: Zuständig lässt sich ändern, sonst bleibt sie erhalten', async () => {
    const { db, ctx } = await device(newServer());
    await db.rows('household_members').update(OTHER_MEMBERSHIP, { role: 'guest' });
    const row = await createTask(db, ctx, input({ ...WEEKLY_AFTER, rotation: TURNS, assigned_to: MY_MEMBERSHIP }), NOW);
    const opened = input({ ...WEEKLY_AFTER, assigned_to: MY_MEMBERSHIP });
    await updateTask(db, ctx, row.id, { ...opened, notes: 'x' }, later(1), opened);
    expect((await task(db, row.id)).rotation).toEqual(TURNS);
    await updateTask(db, ctx, row.id, { ...opened, assigned_to: null }, later(2), opened);
    expect(await task(db, row.id)).toMatchObject({ rotation: null, assigned_to: null });
  });

  it('einmalige Aufgabe im Putzplan: beim Einschalten der Wiederholung ist „ab Erledigung“ vorbelegt', () => {
    const once = formFromTask(input({ category_id: 'bad' }));
    expect(withFrequency(once, 'WEEKLY', TODAY, true).afterDone).toBe(true);
    expect(withFrequency(once, 'WEEKLY', TODAY, false).afterDone).toBe(false);
  });
});

it('Reiter und Suche: Putzaufgaben nur im Putzplan, gesucht wird in Titel, Notiz und Bereich, Erledigtes nur einmal', async () => {
  const { db, ctx } = await device(newServer());
  const bad = await createCategory(db, ctx, { name: 'Bad', icon: null, color: 'blau', cleaning_area: true }, NOW);
  const geld = await createCategory(db, ctx, { name: 'Geld', icon: null, color: 'blau', cleaning_area: false }, NOW);
  await createTask(db, ctx, input({ title: 'Wanne', notes: 'mit Essig', due_on: '2027-05-01', category_id: bad.id }), NOW);
  await createTask(db, ctx, input({ title: 'Essig kaufen', category_id: geld.id }), NOW);
  await createTask(db, ctx, input({ title: 'Steuer', notes: 'ESSIG' }), NOW);
  const once = await createTask(db, ctx, input({ title: 'Essigflecken' }), NOW);
  await completeTask(db, ctx, once.id, null, NOW);
  const weekly = await createTask(db, ctx, input({ title: 'Essigreiniger', due_on: '2026-12-22', recurrence: 'FREQ=WEEKLY' }), NOW);
  await completeTask(db, ctx, weekly.id, '2026-12-22', NOW);
  const done = await completions(db);
  const views = toTaskViews((await db.rows('tasks').toArray()) as TaskRow[], done, people(), ME, [bad, geld] as CategoryRow[]);
  const doneList = doneViews(views, done, new Map(), MY_MEMBERSHIP);
  const titles = (tab: 'todos' | 'putzplan', text: string) => {
    const found = searchTab(views, doneList, tab, text);
    return [found.open.map((t) => t.title).sort(), found.done.map((d) => d.task.title)];
  };
  expect(titles('todos', ' essig ')).toEqual([['Essig kaufen', 'Essigreiniger', 'Steuer'], ['Essigflecken']]);
  expect(titles('putzplan', 'essig')).toEqual([['Wanne'], []]);
  expect(titles('putzplan', 'bad')).toEqual([['Wanne'], []]);
  // Ein Raum ohne offene Aufgabe zeigt trotzdem, wann dort zuletzt etwas erledigt wurde
  const wc = await createTask(db, ctx, input({ title: 'WC', category_id: bad.id }), NOW);
  await completeTask(db, ctx, wc.id, null, NOW);
  const all = toTaskViews((await db.rows('tasks').toArray()) as TaskRow[], await completions(db), people(), ME, [bad]);
  expect(cleaningPlan([], await completions(db), [bad], all)[0]).toMatchObject({ tasks: [], last: { task_id: wc.id } });
  // Der Name einer normalen Kategorie zählt nicht, danach filtert man
  expect(titles('todos', 'geld')).toEqual([[], []]);
  // Bereich gelöscht: Die Aufgabe steht wieder bei den To-dos
  expect(tabOf(toTaskViews(views, done, people(), ME, [])[0]!)).toBe('todos');
});
