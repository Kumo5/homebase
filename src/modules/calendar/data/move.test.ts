import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { HomebaseDB } from '@/shared/db/database';
import { foundationTables } from '@/shared/household/tables';
import { isDetached, moved, movedSeries, moveEvent, snapTime, undoMove, type MoveTo } from './move';
import { calendarRows, occurrencesIn, type Occurrence } from './occurrences';
import { cancelDay, createEvent, deleteEvent, restoreDay, updateDay, updateEvent, type EventInput } from './repository';
import { calendarTables, changeWriteSchema, type ChangeRow, type EventRow } from './tables';

const ME = '11111111-1111-4111-8111-111111111111';
const ctx = { userId: ME, householdId: '22222222-2222-4222-8222-222222222222' };
const at = (minute: number) => new Date(Date.UTC(2026, 11, 24, 9, minute));

const input = (change: Partial<EventInput> = {}): EventInput => ({
  title: 'Chor',
  starts_on: '2026-12-21', // Montag
  start_time: '18:30',
  ends_on: '2026-12-21',
  end_time: '20:00',
  location: null,
  notes: null,
  color: 'blau',
  participants: [],
  recurrence: null,
  visibility: 'household',
  ...change,
});

describe('Uhrzeit und Dauer', () => {
  it('rastet auf Viertelstunden ein, kaum Bewegtes bleibt', () => {
    expect(snapTime('10:00', 70)).toBe('11:15');
    expect(snapTime('10:10', 15)).toBe('10:30');
    expect(snapTime('10:10', 7)).toBeNull();
    expect(snapTime('00:15', -300)).toBe('00:00');
    expect(snapTime('23:00', 300)).toBe('23:45');
  });
  it('die Dauer bleibt, auch über Mitternacht und bei Mehrtägigem', () => {
    expect(moved(input(), { days: 0, time: '23:00' })).toMatchObject({ starts_on: '2026-12-21', ends_on: '2026-12-22', end_time: '00:30' });
    expect(moved(input({ ends_on: '2026-12-22', end_time: '00:30', start_time: '23:00' }), { days: 0, time: '18:30' })).toMatchObject({ ends_on: '2026-12-21', end_time: '20:00' });
    expect(moved(input({ start_time: null, end_time: null, ends_on: '2026-12-24' }), { days: 5, time: null })).toMatchObject({ starts_on: '2026-12-26', ends_on: '2026-12-29', start_time: null });
    expect(moved(input({ end_time: null }), { days: 1, time: '08:00' })).toMatchObject({ starts_on: '2026-12-22', ends_on: '2026-12-22', end_time: null });
  });
  it('über das Jahresende', () => {
    expect(moved(input({ starts_on: '2026-12-31', ends_on: '2027-01-01' }), { days: 1, time: null })).toMatchObject({ starts_on: '2027-01-01', ends_on: '2027-01-02' });
  });
});

describe('Ganze Serie', () => {
  const series = (recurrence: string, start = '2026-12-21') => input({ recurrence, starts_on: start, ends_on: start });
  const by = (days: number): MoveTo => ({ days, time: null });
  const result = (s: EventInput, from: string, days: number) => {
    const next = movedSeries(s, from, by(days));
    return next && [next.starts_on, next.recurrence];
  };
  it('nur die Uhrzeit: Rhythmus bleibt', () => {
    expect(movedSeries(series('FREQ=WEEKLY;BYDAY=MO'), '2026-12-28', { days: 0, time: '19:00' })).toMatchObject({
      starts_on: '2026-12-21',
      start_time: '19:00',
      end_time: '20:30',
      recurrence: 'FREQ=WEEKLY;BYDAY=MO',
    });
  });
  it('wöchentlich: anderer Wochentag, auch für das Ende', () => {
    expect(result(series('FREQ=WEEKLY;BYDAY=MO'), '2026-12-28', 2)).toEqual(['2026-12-23', 'FREQ=WEEKLY;BYDAY=WE']);
    expect(result(series('FREQ=WEEKLY'), '2026-12-28', 2)).toEqual(['2026-12-23', 'FREQ=WEEKLY']);
    expect(result(series('FREQ=WEEKLY;BYDAY=MO;UNTIL=20270105'), '2026-12-28', 2)).toEqual(['2026-12-23', 'FREQ=WEEKLY;BYDAY=WE;UNTIL=20270106']);
  });
  it('mehrere Wochentage: nur der gezogene wandert', () => {
    expect(result(series('FREQ=WEEKLY;BYDAY=MO,WE'), '2026-12-23', 1)).toEqual(['2026-12-21', 'FREQ=WEEKLY;BYDAY=MO,TH']);
    expect(result(series('FREQ=WEEKLY;BYDAY=MO,WE'), '2026-12-28', 3)).toEqual(['2026-12-23', 'FREQ=WEEKLY;BYDAY=WE,TH']);
    expect(result(series('FREQ=WEEKLY;BYDAY=MO,WE'), '2026-12-28', -1)).toEqual(['2026-12-20', 'FREQ=WEEKLY;BYDAY=WE,SU']);
    expect(result(series('FREQ=WEEKLY;BYDAY=MO,WE;UNTIL=20270106'), '2026-12-23', 2)).toEqual(['2026-12-21', 'FREQ=WEEKLY;BYDAY=MO,FR;UNTIL=20270108']);
  });
  it('nicht als Serie auszudrücken oder ohne Wirkung: null', () => {
    expect(result(series('FREQ=DAILY'), '2026-12-23', 1)).toBeNull();
    expect(result(series('FREQ=WEEKLY;BYDAY=MO'), '2026-12-28', 7)).toBeNull();
    // Mittwoch gibt es schon
    expect(result(series('FREQ=WEEKLY;BYDAY=MO,WE'), '2026-12-28', 2)).toBeNull();
    // Alle zwei Wochen: Montag bliebe, Mittwoch läge in der anderen Woche
    expect(result(series('FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE'), '2026-12-23', 5)).toBeNull();
    // Endet an einem Montag: Der letzte Donnerstag brächte einen zusätzlichen Mittwoch mit
    expect(result(series('FREQ=WEEKLY;BYDAY=MO,WE;UNTIL=20270104'), '2026-12-28', 3)).toBeNull();
  });
  it('um einen ganzen Takt verschoben: null, sonst verschwände nur der erste Termin', () => {
    expect(result(series('FREQ=WEEKLY;INTERVAL=2;BYDAY=MO'), '2027-01-04', 14)).toBeNull();
    expect(result(series('FREQ=WEEKLY;INTERVAL=2'), '2027-01-04', -14)).toBeNull();
    expect(result(series('FREQ=DAILY;INTERVAL=2'), '2026-12-23', 2)).toBeNull();
    expect(result(series('FREQ=MONTHLY;BYMONTHDAY=3', '2026-10-03'), '2026-12-03', 31)).toBeNull();
    expect(result(series('FREQ=MONTHLY', '2026-10-03'), '2026-12-03', 31)).toBeNull();
  });
  it('alle paar Tage und Wochen', () => {
    expect(result(series('FREQ=DAILY;INTERVAL=3;UNTIL=20261228'), '2026-12-24', 1)).toEqual(['2026-12-22', 'FREQ=DAILY;INTERVAL=3;UNTIL=20261228']);
    expect(result(series('FREQ=WEEKLY;INTERVAL=2;BYDAY=MO'), '2026-12-21', 7)).toEqual(['2026-12-28', 'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO']);
  });
  it('monatlich und jährlich: neuer Tag im Monat, auch über den Monatswechsel', () => {
    expect(result(series('FREQ=MONTHLY;BYMONTHDAY=15', '2027-01-15'), '2027-03-15', 2)).toEqual(['2027-01-17', 'FREQ=MONTHLY;BYMONTHDAY=17']);
    // Der 28. Februar steht für den 31.
    expect(result(series('FREQ=MONTHLY;BYMONTHDAY=31', '2027-01-31'), '2027-02-28', -2)).toEqual(['2027-01-26', 'FREQ=MONTHLY;BYMONTHDAY=26']);
    expect(result(series('FREQ=MONTHLY;BYMONTHDAY=30', '2027-01-30'), '2027-03-30', 2)).toEqual(['2027-02-01', 'FREQ=MONTHLY;BYMONTHDAY=1']);
    expect(result(series('FREQ=MONTHLY;BYMONTHDAY=15;UNTIL=20270520', '2027-01-15'), '2027-03-15', 10)).toEqual(['2027-01-25', 'FREQ=MONTHLY;BYMONTHDAY=25;UNTIL=20270525']);
    expect(result(series('FREQ=YEARLY;BYMONTHDAY=31', '2020-12-31'), '2026-12-31', 1)).toEqual(['2021-01-01', 'FREQ=YEARLY;BYMONTHDAY=1']);
  });
  it('außerhalb des erlaubten Bereichs: null', () => {
    expect(result(series('FREQ=YEARLY;BYMONTHDAY=1', '1900-01-01'), '2026-01-01', -1)).toBeNull();
  });
});

describe('Speichern und Rückgängig', () => {
  const opened: HomebaseDB[] = [];
  afterEach(() => opened.splice(0).forEach((db) => db.close()));
  function freshDb() {
    const db = new HomebaseDB(crypto.randomUUID(), [...foundationTables, ...calendarTables]);
    opened.push(db);
    return db;
  }
  const rowsOf = async (db: HomebaseDB) =>
    calendarRows((await db.rows('calendar_events').toArray()) as EventRow[], (await db.rows('calendar_event_changes').toArray()) as ChangeRow[], ME);
  const list = async (db: HomebaseDB): Promise<Occurrence[]> => occurrencesIn(await rowsOf(db), '2026-12-20', '2027-01-20');
  const when = (items: Occurrence[]) => items.map((o) => `${o.starts_on} ${o.start_time}`);
  const by = (days: number, time: string | null = null): MoveTo => ({ days, time });

  it('einmaliger Termin: hin und zurück, Inhalt und Fremdes bleiben', async () => {
    const db = freshDb();
    const event = await createEvent(db, ctx, input(), at(0));
    const [item] = await list(db);
    const undo = await moveEvent(db, ctx, item!, by(2, '10:15'), null, at(1));
    expect(when(await list(db))).toEqual(['2026-12-23 10:15']);
    await updateEvent(db, ctx, event.id, { ...input(), title: 'Neuer Titel', starts_on: '2026-12-23', ends_on: '2026-12-23', start_time: '10:15', end_time: '11:45' }, at(2));
    await undoMove(db, ctx, event.id, undo, at(3));
    const [back] = await list(db);
    expect(back).toMatchObject({ starts_on: '2026-12-21', start_time: '18:30', end_time: '20:00', title: 'Neuer Titel' });
  });

  it('nur ein Tag einer Serie; Rückgängig stellt genau diesen zurück', async () => {
    const db = freshDb();
    const event = await createEvent(db, ctx, input({ recurrence: 'FREQ=WEEKLY;BYDAY=MO' }), at(0));
    const before = when(await list(db));
    const undo = await moveEvent(db, ctx, (await list(db))[1]!, by(2), null, at(1));
    expect(when(await list(db))).toEqual(['2026-12-21 18:30', '2026-12-30 18:30', '2027-01-04 18:30', '2027-01-11 18:30', '2027-01-18 18:30']);
    const single = (await list(db))[1]!;
    expect(isDetached(single)).toBe(true);
    // Noch einmal derselbe Tag: Rückgängig führt nur einen Schritt zurück
    const again = await moveEvent(db, ctx, single, by(1, '09:00'), null, at(2));
    await undoMove(db, ctx, event.id, again, at(3));
    expect(when(await list(db))[1]).toBe('2026-12-30 18:30');
    await undoMove(db, ctx, event.id, undo, at(4));
    expect(when(await list(db))).toEqual(before);
  });

  it('abgesagter und wieder eingetragener Tag: Rückgängig hinterlässt eine gültige Zeile', async () => {
    const db = freshDb();
    const event = await createEvent(db, ctx, input({ recurrence: 'FREQ=WEEKLY;BYDAY=MO' }), at(0));
    const before = when(await list(db));
    await cancelDay(db, ctx, event.id, '2026-12-28', at(1));
    await restoreDay(db, ctx, event.id, '2026-12-28', at(2));
    const undo = await moveEvent(db, ctx, (await list(db))[1]!, by(2), null, at(3));
    await undoMove(db, ctx, event.id, undo, at(4));
    expect(when(await list(db))).toEqual(before);
    for (const row of await db.rows('calendar_event_changes').toArray()) expect(changeWriteSchema.safeParse(row).error?.issues ?? []).toEqual([]);
  });

  it('zwei Tage nacheinander: Rückgängig des ersten lässt den zweiten in Ruhe', async () => {
    const db = freshDb();
    const event = await createEvent(db, ctx, input({ recurrence: 'FREQ=WEEKLY;BYDAY=MO' }), at(0));
    await cancelDay(db, ctx, event.id, '2026-12-28', at(1));
    await restoreDay(db, ctx, event.id, '2026-12-28', at(2));
    const items = await list(db);
    const undo = await moveEvent(db, ctx, items[0]!, by(1), null, at(3));
    expect(undo).toHaveLength(1);
    await moveEvent(db, ctx, items[1]!, by(2), null, at(4));
    await undoMove(db, ctx, event.id, undo, at(5));
    expect(when(await list(db)).slice(0, 2)).toEqual(['2026-12-21 18:30', '2026-12-30 18:30']);
  });

  it('nur anders benannt, aber zur selben Zeit: zählt noch zur Serie', async () => {
    const db = freshDb();
    const event = await createEvent(db, ctx, input({ recurrence: 'FREQ=WEEKLY;BYDAY=MO' }), at(0));
    await updateDay(db, ctx, event.id, '2026-12-28', { ...input(), title: 'Probe', starts_on: '2026-12-28', ends_on: '2026-12-28' }, at(1));
    const item = (await list(db))[1]!;
    expect(item.changed).toBe(true);
    expect(isDetached(item)).toBe(false);
  });

  it('ganze Serie auf einen anderen Tag: einzeln Geändertes fällt weg und kommt mit Rückgängig zurück', async () => {
    const db = freshDb();
    const event = await createEvent(db, ctx, input({ recurrence: 'FREQ=WEEKLY;BYDAY=MO' }), at(0));
    await cancelDay(db, ctx, event.id, '2026-12-28', at(1));
    await updateDay(db, ctx, event.id, '2027-01-04', { ...input(), title: 'Generalprobe', starts_on: '2027-01-05', ends_on: '2027-01-05' }, at(2));
    const before = await list(db);
    const all = movedSeries({ ...input(), recurrence: event.recurrence }, '2026-12-21', by(2))!;
    const undo = await moveEvent(db, ctx, before[0]!, by(2), all, at(3));
    expect(when(await list(db))).toEqual(['2026-12-23 18:30', '2026-12-30 18:30', '2027-01-06 18:30', '2027-01-13 18:30', '2027-01-20 18:30']);
    await undoMove(db, ctx, event.id, undo, at(4));
    expect((await list(db)).map((o) => [o.key, o.title, o.starts_on])).toEqual(before.map((o) => [o.key, o.title, o.starts_on]));
  });

  it('ganze Serie auf eine andere Uhrzeit: Abgesagtes bleibt abgesagt', async () => {
    const db = freshDb();
    const event = await createEvent(db, ctx, input({ recurrence: 'FREQ=WEEKLY;BYDAY=MO' }), at(0));
    await cancelDay(db, ctx, event.id, '2026-12-28', at(1));
    const items = await list(db);
    await moveEvent(db, ctx, items[0]!, by(0, '19:00'), movedSeries({ ...input(), recurrence: event.recurrence }, '2026-12-21', by(0, '19:00')), at(2));
    expect(when(await list(db))).toEqual(['2026-12-21 19:00', '2027-01-04 19:00', '2027-01-11 19:00', '2027-01-18 19:00']);
  });

  it('inzwischen gelöscht: weder Verschieben noch Rückgängig beleben ihn wieder', async () => {
    const db = freshDb();
    const event = await createEvent(db, ctx, input(), at(0));
    const item = (await list(db))[0]!;
    const undo = await moveEvent(db, ctx, item, by(1), null, at(1));
    await deleteEvent(db, ctx, event.id, at(2));
    await expect(undoMove(db, ctx, event.id, undo, at(3))).rejects.toThrow();
    await expect(moveEvent(db, ctx, item, by(1), null, at(4))).rejects.toThrow();
    expect(await list(db)).toEqual([]);
  });
});
