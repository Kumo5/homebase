import { describe, expect, it } from 'vitest';
import { remindAt } from '@/modules/calendar/data/reminder';
import { newsMessage, reminders, type HouseholdNow } from './now';

const ME = 'ich';
const NOW = '2027-01-12T17:30';
const empty: HouseholdNow = {
  household_id: 'h1', name: 'Familie', events: [], changes: [], news: [],
  members: [{ id: 'm1', role: 'owner', isMe: true }, { id: 'm2', role: 'member', isMe: false }, { id: 'g', role: 'guest', isMe: false }],
};
const event = (more = {}) =>
  ({ id: 'e1', household_id: 'h1', title: 'Elternabend', starts_on: '2027-01-12', ends_on: '2027-01-12', start_time: '18:30:00', end_time: null, location: 'Grundschule', recurrence: null, participants: [], visibility: 'household', created_by: 'x', reminder_minutes: 60, deleted_at: null, moved_to_private: false, ...more }) as never;
const due = (more = {}, now = NOW, changes: object[] = []) => reminders([{ ...empty, events: [event(more)], changes: changes as never }], ME, now, true);
const news = (more = {}) => ({ kind: 'task', id: 't1', day: null, moved: false, title: 'Altglas wegbringen', starts_on: null, start_time: null, series: false, cleaning: false, by: 'Kim', ...more }) as HouseholdNow['news'][number];
const message = (list: HouseholdNow['news'], detailed = true) => newsMessage([{ ...empty, news: list }], detailed);

describe('Wann erinnert wird', () => {
  it('rechnet über Mitternacht und Monatsende und kennt ganztägige Termine', () => {
    expect(remindAt({ starts_on: '2027-03-01', start_time: '00:05' }, 10)).toBe('2027-02-28T23:55');
    expect(remindAt({ starts_on: '2027-03-01', start_time: '18:30' }, 1440)).toBe('2027-02-28T18:30');
    expect(remindAt({ starts_on: '2027-03-01', start_time: null }, 1440)).toBe('2027-02-28T18:00');
    // Wird ein Termin mit „1 Stunde vorher“ ganztägig, gilt „am selben Tag um 8“
    for (const minutes of [0, 10, 60]) expect(remindAt({ starts_on: '2027-03-01', start_time: null }, minutes)).toBe('2027-03-01T08:00');
  });
});

describe('Termin-Erinnerung', () => {
  it('nennt Titel, Uhrzeit, Tag und Ort; „Kurz“ verrät nur die Uhrzeit', () => {
    expect(due()).toEqual([
      { event_id: 'e1', starts_at: '2027-01-12T18:30', title: 'Elternabend um 18:30', body: 'Heute, Grundschule', page: '/kalender?termin=e1&tag=2027-01-12&haushalt=h1', tag: 'termin-e1:2027-01-12', ttl: 3600 },
    ]);
    expect(reminders([{ ...empty, events: [event()] }], ME, NOW, false)[0]).toMatchObject({ title: 'Termin heute um 18:30', body: '' });
    expect(due({ reminder_minutes: 1440, location: null }, '2027-01-11T18:30')[0]).toMatchObject({ title: 'Elternabend um 18:30', body: 'Morgen' });
    expect(due({ start_time: null }, '2027-01-12T08:00')[0]).toMatchObject({ title: 'Elternabend', starts_at: '2027-01-12T00:00' });
  });

  it('kommt nie zu früh und höchstens 30 Minuten zu spät', () => {
    expect([due({}, '2027-01-12T17:29'), due({}, '2027-01-12T17:59'), due({}, '2027-01-12T18:00')].map((r) => r.length)).toEqual([0, 1, 0]);
    expect(due({ reminder_minutes: null })).toEqual([]);
  });

  it('bekommen die Beteiligten; ohne Beteiligte oder wenn niemand davon mehr da ist, alle', () => {
    expect([['m2'], ['m1', 'm2'], [], ['weg']].map((participants) => due({ participants }).length)).toEqual([0, 1, 1, 1]);
    expect(due({ visibility: 'private', created_by: 'x' })).toEqual([]);
    expect(due({ visibility: 'private', created_by: ME })).toHaveLength(1);
  });

  it('rechnet Serien: abgesagt, verlegt, nicht an diesem Tag', () => {
    const series = { starts_on: '2027-01-05', ends_on: '2027-01-05', recurrence: 'FREQ=WEEKLY;BYDAY=TU' };
    expect(due(series)[0]).toMatchObject({ starts_at: '2027-01-12T18:30', page: '/kalender?termin=e1&tag=2027-01-12&haushalt=h1' });
    expect(due(series, '2027-01-13T17:30')).toEqual([]);
    const change = { event_id: 'e1', original_on: '2027-01-12', cancelled: false, title: 'Später', starts_on: '2027-01-13', ends_on: '2027-01-13', start_time: '20:00:00', end_time: null, location: null, participants: [], deleted_at: null };
    expect(due(series, NOW, [{ ...change, cancelled: true }])).toEqual([]);
    expect(due(series, NOW, [change])).toEqual([]);
    expect(due(series, '2027-01-13T19:00', [change])[0]).toMatchObject({ title: 'Später um 20:00', page: '/kalender?termin=e1&tag=2027-01-12&haushalt=h1' });
  });
});

describe('Neues aus dem Haushalt', () => {
  it('fasst Aufgaben zusammen und sagt, von wem', () => {
    expect(message([news(), news({ id: 't2', title: 'Fahrrad aufpumpen' })])).toEqual({ title: '2 neue Aufgaben für dich', body: 'Kim: Altglas wegbringen +1 weitere', page: '/aufgaben?haushalt=h1' });
    expect(message([news(), news({ id: 't2', title: 'Müll', by: 'Robin' })])!.body).toBe('Altglas wegbringen, Müll');
  });

  it('öffnet bei einer einzigen Sache genau diese', () => {
    expect(message([news()])).toEqual({ title: 'Neue Aufgabe für dich', body: 'Kim: Altglas wegbringen', page: '/aufgaben?ansicht=alle&aufgabe=t1&haushalt=h1' });
    expect(message([news({ cleaning: true })])!.page).toBe('/putzplan?ansicht=bereiche&aufgabe=t1&haushalt=h1');
    expect(message([news({ kind: 'event', id: 'e1', title: 'Zahnarzt', starts_on: '2027-01-15', start_time: '09:00:00', moved: true })])).toEqual({
      title: 'Termin verlegt', body: 'Kim: Zahnarzt (15.1. um 9:00)', page: '/kalender?termin=e1&tag=2027-01-15&haushalt=h1',
    });
    expect(message([news({ kind: 'event', id: 'e1', title: 'Training', starts_on: '2027-01-14', start_time: '18:00:00', day: '2027-01-12', moved: true })])!.page).toBe('/kalender?termin=e1&tag=2027-01-12&haushalt=h1');
  });

  it('trennt Verschiedenes nach Zeilen; „Kurz“ nennt nur die Anzahl', () => {
    const list = [news(), news({ kind: 'event', title: 'Training', starts_on: '2020-01-01', start_time: '18:00:00', series: true }), news({ kind: 'member', title: 'Robin', by: 'Robin' })];
    expect(message(list)).toEqual({
      title: 'Neue Aufgabe für dich · Neuer Termin mit dir · Neu im Haushalt',
      body: '✅ Kim: Altglas wegbringen\n📅 Kim: Training (18:00)\n👋 Robin ist jetzt in „Familie“',
      page: '/?haushalt=h1',
    });
    expect(message(list, false)!.body).toBe('');
  });

  it('zählt eine Serie samt ihren geänderten Tagen einmal', () => {
    const series = news({ kind: 'event', id: 'e1', title: 'Training', starts_on: '2020-01-01', start_time: '19:00:00', series: true, moved: true });
    const day = { ...series, day: '2027-01-12', series: false, starts_on: '2027-01-12' };
    expect(message([day, series])!.title).toBe('Termin verlegt');
    expect(message([day, { ...day, day: '2027-01-19' }])!.title).toBe('2 Termine verlegt');
  });

  it('schweigt, wenn nichts davon mehr stimmt', () => {
    expect(message([])).toBeNull();
  });
});
