import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { HomebaseDB } from '@/shared/db/database';
import { buildExport, hasPrivateRows } from '@/shared/db/exportData';
import { foundationTables } from '@/shared/household/tables';
import { createSyncEngine } from '@/shared/sync/engine';
import { FakeServer, type EarlyGuard } from '@/shared/sync/testing/fakeServer';
import type { SyncRow } from '@/shared/sync/types';
import {
  formErrors,
  formFromInput,
  inputFromForm,
  newEvent,
  toggleWeekday,
  withAllDay,
  withFrequency,
  withStart,
  withStartTime,
} from './form';
import {
  agenda,
  calendarRows,
  cancelledDays,
  changeId,
  earlierStart,
  findOccurrence,
  hasSingleChanges,
  laterEnd,
  occurrencesIn,
  overAt,
  nextEvents,
  tileDays,
  todaysEvents,
} from './occurrences';
import {
  cancelDay,
  createEvent,
  deleteEvent,
  resetDay,
  restoreDay,
  restoreEvent,
  updateDay,
  updateEvent,
  type DayInput,
  type EventInput,
} from './repository';
import { shownReminder, type Reminder } from './reminder';
import { calendarTables, eventSchema, type ChangeRow, type EventRow } from './tables';

const ME = '11111111-1111-4111-8111-111111111111';
const OTHER = '33333333-3333-4333-8333-333333333333';
const HOUSEHOLD = '22222222-2222-4222-8222-222222222222';
const MY_MEMBERSHIP = '44444444-4444-4444-8444-444444444444';
const OTHER_MEMBERSHIP = '55555555-5555-4555-8555-555555555555';
const tables = [...foundationTables, ...calendarTables];
const NOW = new Date(2026, 11, 24, 10, 0); // Donnerstag
const TODAY = '2026-12-24';
const later = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);

const laterOf = (a: string, b: string) => (a > b ? a : b);

/** Wie homebase_private.calendar_events_guard in 0020 */
const eventsGuard: EarlyGuard = (old, row, userId) => {
  if (!old) return row.moved_to_private ? { ...row, title: '–', notes: null, location: null, participants: [] } : row;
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
      updated_at: laterOf(row.updated_at, old.updated_at),
    };
  }
  return row;
};

/** Wie calendar_event_changes_guard: Einzelne Tage folgen ihrem Termin, privat Gemeintes wird bei Gemeinsamem verworfen */
function newServer(): FakeServer {
  const changesGuard: EarlyGuard = (old, row) => {
    const event = server.table('calendar_events').get(String(row.event_id));
    if (!event) return row;
    if (event.moved_to_private || (event.visibility === 'household' && row.visibility === 'private')) {
      if (old) return { ...old, updated_at: row.updated_at };
      return { ...row, cancelled: true, title: null, starts_on: null, ends_on: null, notes: null, participants: [], deleted_at: row.updated_at };
    }
    return { ...row, visibility: event.visibility };
  };
  const server: FakeServer = new FakeServer(
    {
      calendar_events: ['household_id', 'created_by', 'created_at'],
      calendar_event_changes: ['household_id', 'event_id', 'original_on', 'created_by', 'created_at'],
    },
    { calendar_event_changes: { event_id: 'calendar_events' } },
    {},
    { calendar_events: eventsGuard, calendar_event_changes: changesGuard },
  );
  return server;
}

const dbs: HomebaseDB[] = [];
let counter = 0;

async function device(server = newServer(), userId = ME, role = 'member') {
  const db = new HomebaseDB(`calendar-${++counter}`, tables);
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
      role: user === userId ? role : 'member',
      updated_at: '2026-01-01T00:00:00.000Z',
      deleted_at: null,
    } as SyncRow);
  }
  return { db, engine, ctx: { userId, householdId: HOUSEHOLD } };
}

const input = (patch: Partial<EventInput> = {}): EventInput => ({
  title: 'Zahnarzt',
  starts_on: TODAY,
  start_time: '09:00',
  ends_on: TODAY,
  end_time: '10:00',
  location: null,
  notes: null,
  color: 'blau',
  participants: [],
  recurrence: null,
  reminder_minutes: null,
  visibility: 'household',
  ...patch,
});
const WEEKLY = input({ title: 'Chor', start_time: '19:00', end_time: '20:30', recurrence: 'FREQ=WEEKLY;BYDAY=TH' });
const dayOf = (e: EventInput, day: string, patch: Partial<DayInput> = {}): DayInput => {
  const { recurrence: _r, visibility: _v, ...rest } = e;
  return { ...rest, starts_on: day, ends_on: day, ...patch };
};

const eventRow = async (db: HomebaseDB, id: string) => (await db.rows('calendar_events').get(id)) as EventRow;
const changeRow = async (db: HomebaseDB, id: string, day: string) =>
  (await db.rows('calendar_event_changes').get(changeId(id, day))) as ChangeRow | undefined;
const load = async (db: HomebaseDB, userId = ME) =>
  calendarRows(
    (await db.rows('calendar_events').toArray()) as EventRow[],
    (await db.rows('calendar_event_changes').toArray()) as ChangeRow[],
    userId,
  );
const listed = async (db: HomebaseDB, from: string, to: string) =>
  occurrencesIn(await load(db), from, to).map((o) => `${o.starts_on} ${o.start_time ?? '-'} ${o.title}`);

afterEach(async () => {
  for (const db of dbs.splice(0)) {
    db.close();
    await db.delete();
  }
});

describe('Termine berechnen', () => {
  it('einmalig, mehrtägig und über Mitternacht', async () => {
    const { db, ctx } = await device();
    await createEvent(db, ctx, input({ title: 'Urlaub', start_time: null, end_time: null, ends_on: '2026-12-27' }), NOW);
    await createEvent(db, ctx, input({ title: 'Silvester', starts_on: '2026-12-31', start_time: '20:00', ends_on: '2027-01-01', end_time: '02:00' }), NOW);
    expect(await listed(db, '2026-12-26', '2026-12-26')).toEqual(['2026-12-24 - Urlaub']);
    expect(await listed(db, '2026-12-28', '2026-12-30')).toEqual([]);
    expect(await listed(db, '2027-01-01', '2027-01-01')).toEqual(['2026-12-31 20:00 Silvester']);
    // Läuft er schon, steht er in der Agenda am ersten gezeigten Tag
    expect(agenda(await load(db), '2026-12-26', '2026-12-31').map((d) => [d.day, d.items.length])).toEqual([
      ['2026-12-26', 1],
      ['2026-12-31', 1],
    ]);
  });

  it('Geburtstag vor 2000, auch am 29. Februar', async () => {
    const { db, ctx } = await device();
    await createEvent(
      db,
      ctx,
      input({ title: 'Geburtstag', starts_on: '1952-02-29', ends_on: '1952-02-29', start_time: null, end_time: null, recurrence: 'FREQ=YEARLY;BYMONTHDAY=29' }),
      NOW,
    );
    expect(await listed(db, '2027-01-01', '2028-12-31')).toEqual(['2027-02-28 - Geburtstag', '2028-02-29 - Geburtstag']);
    await expect(createEvent(db, ctx, input({ starts_on: '1899-12-31', ends_on: '1899-12-31' }), NOW)).rejects.toThrow();
  });

  it('mehrtägige Serie: läuft sie am ersten Tag des Zeitraums schon, gehört sie dazu', async () => {
    const { db, ctx } = await device();
    await createEvent(
      db,
      ctx,
      input({ title: 'Lager', starts_on: '2026-12-04', ends_on: '2026-12-06', start_time: null, end_time: null, recurrence: 'FREQ=WEEKLY;BYDAY=FR' }),
      NOW,
    );
    expect(await listed(db, '2026-12-13', '2026-12-18')).toEqual(['2026-12-11 - Lager', '2026-12-18 - Lager']);
  });

  it('Serie endet am letzten Tag einschließlich; „Weitere“ und „Frühere“ finden nur, was es gibt', async () => {
    const { db, ctx } = await device();
    await createEvent(db, ctx, { ...WEEKLY, recurrence: 'FREQ=WEEKLY;BYDAY=TH;UNTIL=20270107' }, NOW);
    expect(await listed(db, TODAY, '2027-12-31')).toHaveLength(3);
    const rows = await load(db);
    expect(laterEnd(rows, '2027-01-07')).toBeNull();
    expect(laterEnd(rows, '2026-12-31')).not.toBeNull();
    expect(earlierStart(rows, TODAY)).toBeNull();
    expect(earlierStart(rows, '2030-01-01')! <= '2027-01-07').toBe(true);
  });

  it('weit entfernte tägliche Serie: „Spätere“ zeigt nur ein Stück; unsinniger Tag in der Adresse stört nicht', async () => {
    const { db, ctx } = await device();
    const e = await createEvent(db, ctx, input({ starts_on: '2126-12-24', ends_on: '2126-12-24', recurrence: 'FREQ=DAILY' }), NOW);
    const rows = await load(db);
    expect(laterEnd(rows, TODAY)).toBe('2127-03-26');
    expect(findOccurrence(rows, e.id, 'abc')).toBeUndefined();
  });

  it('Kachel: heute und morgen, Ganztägiges zuerst', async () => {
    const { db, ctx } = await device();
    for (const hour of ['12', '08', '10', '09']) await createEvent(db, ctx, input({ title: hour, start_time: `${hour}:00`, end_time: null }), NOW);
    await createEvent(db, ctx, input({ title: 'ganz', start_time: null, end_time: null }), NOW);
    await createEvent(db, ctx, input({ title: 'übermorgen', starts_on: '2026-12-26', ends_on: '2026-12-26' }), NOW);
    await createEvent(db, ctx, input({ title: 'morgen', starts_on: '2026-12-25', ends_on: '2026-12-25' }), NOW);
    const rows = await load(db);
    expect(tileDays(rows, TODAY).map((d) => d.item.title)).toEqual(['ganz', '08', '09', '10', '12', 'morgen']);
    expect(todaysEvents(rows, TODAY).map((i) => i.title)).toEqual(['ganz', '08', '09', '10', '12']);
    // Seit gestern Abend: steht unter dem Ganztägigen, nicht darüber
    await createEvent(db, ctx, input({ title: 'Feier', starts_on: '2026-12-23', start_time: '20:00', ends_on: TODAY, end_time: '02:00' }), NOW);
    expect(todaysEvents(await load(db), TODAY).map((i) => i.title)).toEqual(['ganz', 'Feier', '08', '09', '10', '12']);
  });

  it('Widget: nächste Termine, Mehrtägiges nur einmal, heute schon Vorbeies nicht', async () => {
    const { db, ctx } = await device();
    await createEvent(db, ctx, input({ title: 'vorbei', start_time: '08:00', end_time: '09:00' }), NOW);
    await createEvent(db, ctx, input({ title: 'Reise', start_time: null, end_time: null, starts_on: '2026-12-23', ends_on: '2026-12-27' }), NOW);
    await createEvent(db, ctx, input({ title: 'Abend', start_time: '19:00', end_time: '21:00' }), NOW);
    await createEvent(db, ctx, input({ title: 'später', starts_on: '2026-12-26', ends_on: '2026-12-26' }), NOW);
    const next = nextEvents(await load(db), TODAY, '2027-01-20', '10:00');
    expect(next.map((n) => [n.day, n.item.title])).toEqual([[TODAY, 'Reise'], [TODAY, 'Abend'], ['2026-12-26', 'später']]);
  });

  it('Karte „Heute“: ab wann ein Termin vorbei ist', () => {
    const over = (starts_on: string, start_time: string | null, ends_on: string, end_time: string | null) => overAt({ starts_on, start_time, ends_on, end_time }, TODAY);
    expect(over(TODAY, '09:00', TODAY, '10:30')).toBe('10:30');
    expect(over(TODAY, null, TODAY, null)).toBeNull();
    // Ohne Ende eine Stunde, kurz vor Mitternacht bis zum Schluss
    expect(over(TODAY, '09:15', TODAY, null)).toBe('10:15');
    expect(over(TODAY, '09:15', TODAY, '09:15')).toBe('10:15');
    expect(over(TODAY, '23:15', TODAY, null)).toBeNull();
    // Über Nacht: bis Mitternacht oder weiter bleibt er stehen, seit gestern endet er heute
    expect(over(TODAY, '20:00', '2026-12-25', '00:00')).toBeNull();
    expect(over(TODAY, '20:00', '2026-12-25', '02:00')).toBeNull();
    expect(over('2026-12-23', '20:00', TODAY, '02:00')).toBe('02:00');
    expect(over('2026-12-23', '20:00', TODAY, '20:00')).toBe('20:00');
    expect(over('2026-12-23', '20:00', TODAY, null)).toBeNull();
  });

  it('fremdes Privates wird nie gezeigt, auch wenn es lokal läge', async () => {
    const { db, ctx } = await device();
    await createEvent(db, ctx, input({ visibility: 'private' }), NOW);
    expect((await load(db, OTHER)).events).toHaveLength(0);
    expect((await load(db, ME)).events).toHaveLength(1);
  });
});

describe('Nur diesen Termin', () => {
  it('ändern und verschieben, der Rest der Serie bleibt', async () => {
    const { db, ctx } = await device();
    const e = await createEvent(db, ctx, WEEKLY, NOW);
    await updateDay(db, ctx, e.id, '2026-12-31', dayOf(WEEKLY, '2026-12-30', { title: 'Generalprobe' }), NOW);
    expect(await listed(db, TODAY, '2027-01-07')).toEqual(['2026-12-24 19:00 Chor', '2026-12-30 19:00 Generalprobe', '2027-01-07 19:00 Chor']);
    // aus dem Zeitraum hinaus und hinein verschoben
    expect(await listed(db, '2026-12-31', '2026-12-31')).toEqual([]);
    expect(await listed(db, '2026-12-30', '2026-12-30')).toHaveLength(1);
    await resetDay(db, ctx, e.id, '2026-12-31', later(1));
    expect(await listed(db, '2026-12-31', '2026-12-31')).toEqual(['2026-12-31 19:00 Chor']);
  });

  it('unverändert gespeichert schreibt nichts', async () => {
    const { db, ctx } = await device();
    const e = await createEvent(db, ctx, WEEKLY, NOW);
    await db._outbox.clear();
    await updateDay(db, ctx, e.id, '2026-12-31', dayOf(WEEKLY, '2026-12-31'), later(1));
    await updateEvent(db, ctx, e.id, WEEKLY, later(1), WEEKLY);
    expect(await db._outbox.count()).toBe(0);
    expect(await changeRow(db, e.id, '2026-12-31')).toBeUndefined();
  });

  it('absagen und wieder eintragen, auch mit einzelner Änderung davor', async () => {
    const { db, ctx } = await device();
    const e = await createEvent(db, ctx, WEEKLY, NOW);
    await cancelDay(db, ctx, e.id, '2026-12-31', NOW);
    let rows = await load(db);
    expect(findOccurrence(rows, e.id, '2026-12-31')).toBeUndefined();
    expect(cancelledDays(rows, rows.events[0]!)).toEqual(['2026-12-31']);
    await restoreDay(db, ctx, e.id, '2026-12-31', later(1));
    rows = await load(db);
    expect(findOccurrence(rows, e.id, '2026-12-31')).toMatchObject({ title: 'Chor', changed: false });

    await updateDay(db, ctx, e.id, '2026-12-31', dayOf(WEEKLY, '2026-12-31', { title: 'Probe' }), later(2));
    await cancelDay(db, ctx, e.id, '2026-12-31', later(3));
    await restoreDay(db, ctx, e.id, '2026-12-31', later(4));
    expect(findOccurrence(await load(db), e.id, '2026-12-31')).toMatchObject({ title: 'Probe', changed: true });
  });

  it('ein Tag außerhalb der Serie wird abgelehnt', async () => {
    const { db, ctx } = await device();
    const e = await createEvent(db, ctx, WEEKLY, NOW);
    await expect(cancelDay(db, ctx, e.id, '2026-12-30', NOW)).rejects.toThrow();
  });
});

describe('Alle Termine einer Serie', () => {
  it('andere Uhrzeit: einzeln Geändertes behält nur, was dort abweicht', async () => {
    const { db, ctx } = await device();
    const e = await createEvent(db, ctx, WEEKLY, NOW);
    await updateDay(db, ctx, e.id, '2026-12-31', dayOf(WEEKLY, '2026-12-31', { title: 'Generalprobe' }), NOW);
    await updateDay(db, ctx, e.id, '2027-01-07', dayOf(WEEKLY, '2027-01-07', { start_time: '17:00', end_time: '18:00' }), NOW);
    await updateEvent(db, ctx, e.id, { ...WEEKLY, title: 'Singkreis', start_time: '18:30', end_time: '20:00' }, later(1), WEEKLY);
    expect(await listed(db, TODAY, '2027-01-14')).toEqual([
      '2026-12-24 18:30 Singkreis',
      '2026-12-31 18:30 Generalprobe',
      '2027-01-07 17:00 Singkreis',
      '2027-01-14 18:30 Singkreis',
    ]);
  });

  it('neuer Rhythmus setzt einzelne Tage zurück, ein anderes Ende nicht', async () => {
    const { db, ctx } = await device();
    const e = await createEvent(db, ctx, WEEKLY, NOW);
    await cancelDay(db, ctx, e.id, '2026-12-31', NOW);
    const withEnd = { ...WEEKLY, recurrence: 'FREQ=WEEKLY;BYDAY=TH;UNTIL=20270201' };
    await updateEvent(db, ctx, e.id, withEnd, later(1), WEEKLY);
    let rows = await load(db);
    expect(hasSingleChanges(rows, rows.events[0]!)).toBe(true);
    await updateEvent(db, ctx, e.id, { ...withEnd, recurrence: 'FREQ=DAILY' }, later(2), withEnd);
    rows = await load(db);
    expect(hasSingleChanges(rows, rows.events[0]!)).toBe(false);
    expect((await changeRow(db, e.id, '2026-12-31'))!.deleted_at).not.toBeNull();
  });

  it('nur Angefasstes wird gespeichert, sonst gilt, was inzwischen jemand geändert hat', async () => {
    const { db, ctx } = await device();
    const e = await createEvent(db, ctx, input(), NOW);
    await updateEvent(db, ctx, e.id, input({ location: 'Hauptstraße 1' }), later(1), input());
    await updateEvent(db, ctx, e.id, input({ title: 'Kontrolle' }), later(2), input());
    expect(await eventRow(db, e.id)).toMatchObject({ title: 'Kontrolle', location: 'Hauptstraße 1' });
  });

  it('löschen und rückgängig', async () => {
    const { db, ctx } = await device();
    const e = await createEvent(db, ctx, WEEKLY, NOW);
    await cancelDay(db, ctx, e.id, '2026-12-31', NOW);
    await deleteEvent(db, ctx, e.id, later(1));
    expect(await listed(db, TODAY, '2027-01-07')).toEqual([]);
    await restoreEvent(db, e.id, later(2));
    expect(await listed(db, TODAY, '2027-01-07')).toEqual(['2026-12-24 19:00 Chor', '2027-01-07 19:00 Chor']);
  });
});

describe('Für alle und nur für mich', () => {
  it('privat stellen: gemeinsame Zeile behält den alten Inhalt, einzelne Tage ziehen mit um', async () => {
    const server = newServer();
    const a = await device(server);
    const b = await device(server, OTHER);
    const e = await createEvent(a.db, a.ctx, { ...WEEKLY, participants: [OTHER_MEMBERSHIP] }, NOW);
    await updateDay(a.db, a.ctx, e.id, '2026-12-31', dayOf(WEEKLY, '2026-12-31', { title: 'Generalprobe', participants: [OTHER_MEMBERSHIP] }), NOW);
    await a.engine.sync();
    await b.engine.sync();
    const copy = await updateEvent(a.db, a.ctx, e.id, { ...WEEKLY, notes: 'geheim', visibility: 'private' }, later(1));
    expect(copy.id).not.toBe(e.id);
    expect(copy).toMatchObject({ visibility: 'private', participants: [], notes: 'geheim' });
    expect(await changeRow(a.db, copy.id, '2026-12-31')).toMatchObject({ title: 'Generalprobe', visibility: 'private', participants: [] });
    expect(await listed(a.db, TODAY, '2026-12-31')).toEqual(['2026-12-24 19:00 Chor', '2026-12-31 19:00 Generalprobe']);
    await restoreEvent(a.db, e.id, later(2));
    expect((await eventRow(a.db, e.id)).deleted_at).not.toBeNull();
    await a.engine.sync();
    expect(server.table('calendar_events').get(e.id)).toMatchObject({ moved_to_private: true, notes: null, title: 'Chor' });
    await b.engine.sync();
    expect((await load(b.db, OTHER)).events).toHaveLength(0);
  });

  it('privat stellen darf nur, wer ihn angelegt hat', async () => {
    const server = newServer();
    const a = await device(server);
    const b = await device(server, OTHER);
    const e = await createEvent(a.db, a.ctx, input(), NOW);
    await a.engine.sync();
    await b.engine.sync();
    await expect(updateEvent(b.db, b.ctx, e.id, input({ visibility: 'private' }), later(1))).rejects.toThrow();
  });

  it('als privat geöffnet, inzwischen freigegeben: nichts landet still bei den anderen', async () => {
    const { db, ctx } = await device();
    const mine = { ...WEEKLY, visibility: 'private' as const };
    const e = await createEvent(db, ctx, mine, NOW);
    await updateEvent(db, ctx, e.id, WEEKLY, later(1), mine);
    await expect(updateEvent(db, ctx, e.id, { ...mine, notes: 'geheim' }, later(2), mine)).rejects.toThrow();
    const day = { ...mine, starts_on: '2026-12-31', ends_on: '2026-12-31' };
    await expect(updateDay(db, ctx, e.id, '2026-12-31', { ...day, notes: 'geheim' }, later(2), day)).rejects.toThrow();
    expect((await eventRow(db, e.id)).notes).toBeNull();
  });

  it('freigeben: einzelne Tage werden im selben Schritt gemeinsam und kommen bei den anderen an', async () => {
    const server = newServer();
    const a = await device(server);
    const b = await device(server, OTHER);
    const mine = { ...WEEKLY, visibility: 'private' as const };
    const e = await createEvent(a.db, a.ctx, mine, NOW);
    await updateDay(a.db, a.ctx, e.id, '2026-12-31', dayOf(WEEKLY, '2026-12-31', { title: 'Generalprobe' }), NOW);
    await updateEvent(a.db, a.ctx, e.id, WEEKLY, later(1), mine);
    expect(await changeRow(a.db, e.id, '2026-12-31')).toMatchObject({ visibility: 'household', title: 'Generalprobe' });
    await a.engine.sync();
    await b.engine.sync();
    expect(await listed(b.db, TODAY, '2026-12-31')).toEqual(['2026-12-24 19:00 Chor', '2026-12-31 19:00 Generalprobe']);
  });
});

describe('Abgleich', () => {
  it('zwei Geräte ändern offline denselben Tag: eine Zeile, die neuere Änderung gilt', async () => {
    const server = newServer();
    const a = await device(server);
    const b = await device(server, OTHER);
    const e = await createEvent(a.db, a.ctx, WEEKLY, NOW);
    await a.engine.sync();
    await b.engine.sync();
    await updateDay(a.db, a.ctx, e.id, '2026-12-31', dayOf(WEEKLY, '2026-12-31', { title: 'A' }), later(1));
    await cancelDay(b.db, b.ctx, e.id, '2026-12-31', later(2));
    await b.engine.sync();
    await a.engine.sync();
    await b.engine.sync();
    expect(server.table('calendar_event_changes').size).toBe(1);
    expect(await listed(a.db, '2026-12-31', '2026-12-31')).toEqual([]);
    expect(await listed(b.db, '2026-12-31', '2026-12-31')).toEqual([]);
  });

  it('Gäste schreiben nichts; Uhrzeiten vom Server mit Sekunden werden angenommen', async () => {
    const { db, ctx } = await device(newServer(), ME, 'guest');
    await expect(createEvent(db, ctx, input(), NOW)).rejects.toThrow();
    const member = await device();
    const row = await createEvent(member.db, member.ctx, input(), NOW);
    const sent = { ...row, server_updated_at: '2026-12-24T09:00:00+00:00', start_time: '09:00:00', end_time: '10:00:00' };
    expect(eventSchema.safeParse(sent).success).toBe(true);
    expect(eventSchema.safeParse({ ...sent, end_time: '08:00:00' }).success).toBe(false);
    await member.db.rows('calendar_events').put(sent);
    await member.db._outbox.clear();
    await updateEvent(member.db, member.ctx, row.id, input(), later(1), input());
    expect(await member.db._outbox.count()).toBe(0);
  });

  it('Export: Einzelne Tage gelöschter oder umgezogener Serien zählen nicht mehr', async () => {
    const { db, ctx } = await device();
    const moved = await createEvent(db, ctx, WEEKLY, NOW);
    await updateDay(db, ctx, moved.id, '2026-12-31', dayOf(WEEKLY, '2026-12-31', { title: 'Probe' }), NOW);
    const copy = await updateEvent(db, ctx, moved.id, { ...WEEKLY, visibility: 'private' }, later(1));
    const plain = await buildExport(db, tables, HOUSEHOLD, ME, NOW);
    expect(plain.tables.calendar_event_changes).toEqual([]);
    expect(await hasPrivateRows(db, tables, HOUSEHOLD)).toBe(true);
    await deleteEvent(db, ctx, copy.id, later(2));
    expect(await hasPrivateRows(db, tables, HOUSEHOLD)).toBe(false);
  });

  it('Export: Privates samt einzelnen Tagen nur auf Wunsch', async () => {
    const { db, ctx } = await device();
    await createEvent(db, ctx, input(), NOW);
    const secret = await createEvent(db, ctx, { ...WEEKLY, visibility: 'private' }, NOW);
    await cancelDay(db, ctx, secret.id, '2026-12-31', NOW);
    expect(await hasPrivateRows(db, tables, HOUSEHOLD)).toBe(true);
    const plain = await buildExport(db, tables, HOUSEHOLD, ME, NOW);
    expect([plain.tables.calendar_events!.length, plain.tables.calendar_event_changes!.length]).toEqual([1, 0]);
    const full = await buildExport(db, tables, HOUSEHOLD, ME, NOW, { includePrivate: true });
    expect([full.tables.calendar_events!.length, full.tables.calendar_event_changes!.length]).toEqual([2, 1]);
  });
});

describe('Formular', () => {
  const form = (patch: Partial<EventInput> = {}) => formFromInput(input(patch));

  it('hin und zurück bleibt alles gleich', () => {
    for (const e of [input(), WEEKLY, input({ start_time: null, end_time: null }), input({ recurrence: 'FREQ=MONTHLY;INTERVAL=2;BYMONTHDAY=31;UNTIL=20271231' })]) {
      expect(inputFromForm(formFromInput(e))).toMatchObject({ ...e, location: '', notes: '' });
    }
  });

  it('Vorbelegung: nächste volle Stunde, spätabends morgen, an anderen Tagen 9 Uhr', () => {
    expect(newEvent(TODAY, NOW)).toMatchObject({ starts_on: TODAY, start_time: '11:00', end_time: '12:00', visibility: 'household' });
    expect(newEvent(TODAY, new Date(2026, 11, 24, 21, 30))).toMatchObject({ start_time: '22:00', end_time: '23:00', ends_on: TODAY });
    expect(newEvent(TODAY, new Date(2026, 11, 24, 22, 30))).toMatchObject({ starts_on: '2026-12-25', start_time: '09:00', ends_on: '2026-12-25' });
    expect(newEvent(TODAY, new Date(2026, 11, 24, 0, 20))).toMatchObject({ starts_on: TODAY, start_time: '09:00' });
    expect(newEvent(TODAY, NOW, '2027-01-04')).toMatchObject({ starts_on: '2027-01-04', start_time: '09:00' });
  });

  it('das Ende wandert mit dem Beginn, auch über Mitternacht', () => {
    expect(withStart(form({ ends_on: '2026-12-26' }), '2027-01-01')).toMatchObject({ endsOn: '2027-01-03' });
    expect(withStartTime(form(), '23:30')).toMatchObject({ endsOn: '2026-12-25', endTime: '00:30' });
    expect(withStartTime(withStartTime(form(), '23:30'), '09:00')).toMatchObject({ endsOn: TODAY, endTime: '10:00' });
    expect(withAllDay(form({ start_time: null, end_time: null }), false)).toMatchObject({ startTime: '09:00', endTime: '10:00' });
  });

  it('Tippen im Datums- und Uhrzeitfeld: Zwischenstände verderben die Dauer nicht', () => {
    const typed = (f: ReturnType<typeof form>, ...days: string[]) => days.reduce(withStart, f);
    expect(typed(form(), '0001-12-24', '0019-12-24', '0198-12-24', '1985-12-24')).toMatchObject({ endsOn: '1985-12-24' });
    expect(typed(form({ ends_on: '2026-12-27' }), '', '0202-12-24', '2027-12-24')).toMatchObject({ endsOn: '2027-12-27' });
    expect(withStartTime(withStartTime(form(), ''), '14:00')).toMatchObject({ endTime: '15:00', endsOn: TODAY });
    const timed = withAllDay(form({ start_time: null, end_time: null }), false);
    expect(withStartTime(timed, '12:00')).toMatchObject({ endTime: '13:00' });
  });

  it('Wochentage und Beginn passen immer zusammen', () => {
    const weekly = withFrequency(form(), 'WEEKLY');
    expect(weekly.byDay).toEqual(['TH']);
    expect(toggleWeekday(weekly, 'TH').byDay).toEqual(['TH']);
    const moved = toggleWeekday(toggleWeekday(weekly, 'MO'), 'TH');
    expect(moved).toMatchObject({ byDay: ['MO'], startsOn: '2026-12-28', endsOn: '2026-12-28' });
    expect(withStart(weekly, '2026-12-26').byDay).toEqual(['SA']);
  });

  it('Fehler: Ende vor Beginn, zu lang, Titel und Uhrzeit fehlen', () => {
    expect(formErrors(form())).toEqual({});
    expect(formErrors(form({ end_time: '08:00' }))).toEqual({ end: true });
    expect(formErrors({ ...form(), title: ' ', startTime: '' })).toEqual({ title: true, startTime: true });
    expect(formErrors(form({ ends_on: '2028-01-01' }))).toEqual({ tooLong: true });
    expect(formErrors({ ...form(), freq: 'DAILY', interval: '0', until: '2026-12-01' })).toEqual({ interval: true, until: true });
  });
});

describe('Erinnerung (0029)', () => {
  it('Öffnen und Speichern ohne Änderung fasst einen Termin von früher nicht an', async () => {
    const { db, ctx } = await device();
    const event = await createEvent(db, ctx, input(), NOW);
    // Vor 0029 heruntergeladen: Das Feld fehlt ganz
    await db.rows('calendar_events').toCollection().modify((row) => void delete row.reminder_minutes);
    await db._outbox.clear();
    const same = inputFromForm(formFromInput(input()));
    await updateEvent(db, ctx, event.id, same, later(1), same);
    expect(await db._outbox.count()).toBe(0);
    await updateEvent(db, ctx, event.id, { ...same, reminder_minutes: 60 }, later(2), same);
    expect((await eventRow(db, event.id)).reminder_minutes).toBe(60);
    expect(await db._outbox.count()).toBe(1);
  });

  it('bleibt, wenn jemand nur den Titel ändert, und geht mit in die private Kopie', async () => {
    const { db, ctx } = await device();
    const event = await createEvent(db, ctx, input({ reminder_minutes: 10 }), NOW);
    // Im offenen Formular stand noch „Keine“, inzwischen hat jemand 10 Minuten gewählt
    await updateEvent(db, ctx, event.id, input({ title: 'Zahnarzt neu' }), later(1), input());
    expect(await eventRow(db, event.id)).toMatchObject({ title: 'Zahnarzt neu', reminder_minutes: 10 });
    const copy = await updateEvent(db, ctx, event.id, input({ title: 'Zahnarzt neu', reminder_minutes: 10, visibility: 'private' }), later(2));
    expect(copy).toMatchObject({ visibility: 'private', reminder_minutes: 10 });
  });

  it('kennt ganztägig nur zwei Zeiten und behält beim Umschalten die Wahl', () => {
    expect([0, 10, 60, 1440].map((m) => shownReminder(m as Reminder, true))).toEqual([0, 0, 0, 1440]);
    expect(shownReminder(60, false)).toBe(60);
    const form = formFromInput(input({ reminder_minutes: 60 }));
    expect(inputFromForm(withAllDay(withAllDay(form, true), false)).reminder_minutes).toBe(60);
  });
});
