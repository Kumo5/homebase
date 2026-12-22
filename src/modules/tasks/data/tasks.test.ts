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
import { formFromTask, withDate, withFrequency } from './form';
import { completionId } from './due';
import { taskSchema, tasksTables, type CompletionRow, type TaskRow } from './tables';
import { assignableMembers, doneViews, groupTasks, openTasks, tileTasks, toTaskViews } from './views';

const ME = '11111111-1111-4111-8111-111111111111';
const OTHER = '33333333-3333-4333-8333-333333333333';
const HOUSEHOLD = '22222222-2222-4222-8222-222222222222';
const MY_MEMBERSHIP = '44444444-4444-4444-8444-444444444444';
const OTHER_MEMBERSHIP = '55555555-5555-4555-8555-555555555555';
const tables = [...foundationTables, ...tasksTables];
const NOW = new Date(2026, 11, 22, 10, 0); // Dienstag
const later = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);

/** Wie homebase_private.tasks_guard in 0016 (läuft vor dem Vergleich der Änderungszeit) */
const tasksGuard: EarlyGuard = (old, row, userId) => {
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
    expect(tileTasks(views, '2026-12-22').tasks.map((t) => t.title)).toEqual(['überfällig', 'früh', 'spät']);

    const withGuest = [members[0]!, member(OTHER_MEMBERSHIP, { role: 'guest' })];
    expect(assignableMembers(withGuest)).toHaveLength(1);
    expect(tileTasks(toTaskViews(rows, [], withGuest, ME), '2026-12-22').tasks.map((t) => t.title)).toContain('fremd');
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
