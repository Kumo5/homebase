import { describe, expect, it } from 'vitest';
import type { TaskEntry } from '@/modules/tasks/api';
import { eventMatches, taskMatches } from './filter';
import { agenda, calendarRows, earlierStart, laterEnd, type Occurrence } from './occurrences';
import type { ChangeRow, EventRow } from './tables';

const me = { id: 'kim', isMe: true };
const alex = { id: 'alex', isMe: false };
const active = new Set(['kim', 'alex', 'gast']);
const event = (participants: string[], visibility = 'household') => ({ participants, event: { visibility } }) as unknown as Occurrence;
const task = (assignee: string | null, visibility = 'household') => ({ task: { visibility, assignee: assignee ? { id: assignee } : null } }) as unknown as TaskEntry;

describe('Personenfilter', () => {
  it('Termine: eigene Teilnahme, ohne Person sichtbar, Ausgetretene zählen nicht, Privates nur bei mir', () => {
    expect([event(['alex']), event(['kim', 'alex']), event([]), event(['weg']), event(['weg', 'kim'])].map((e) => eventMatches(e, alex, active))).toEqual([
      true, true, true, true, false,
    ]);
    expect([me, alex].map((p) => eventMatches(event([], 'private'), p, active))).toEqual([true, false]);
  });

  it('Aufgaben: zuständig oder niemand, Privates nur bei mir', () => {
    expect([task('alex'), task('kim'), task(null)].map((e) => taskMatches(e, alex))).toEqual([true, false, true]);
    expect([me, alex].map((p) => taskMatches(task(null, 'private'), p))).toEqual([true, false]);
  });

  it('gilt je Tag: An einem Tag der Serie ist jemand anderes dabei', () => {
    const base = { starts_on: '2026-12-24', ends_on: '2026-12-24', start_time: null, end_time: null, location: null, notes: null, color: 'blau', deleted_at: null, visibility: 'household' };
    const series = { ...base, id: 'e', title: 'Training', recurrence: 'FREQ=WEEKLY', participants: ['kim'] } as unknown as EventRow;
    const change = { ...base, id: 'c', event_id: 'e', original_on: '2026-12-31', starts_on: '2026-12-31', ends_on: '2026-12-31', title: 'Training', cancelled: false, participants: ['alex'] } as unknown as ChangeRow;
    const rows = { ...calendarRows([series], [change], 'ich'), keep: (o: Pick<Occurrence, 'participants' | 'event'>) => eventMatches(o, alex, active) };
    expect(laterEnd(rows, '2027-01-10')).toBeNull();
    expect(earlierStart(rows, '2027-01-10')).toBe('2026-09-30');
    // Eine Serie, die nicht zum Filter passt, darf nicht Tag für Tag bis 2200 abgesucht werden
    const daily = { ...calendarRows(Array.from({ length: 20 }, (_, i) => ({ ...series, id: `d${i}`, recurrence: 'FREQ=DAILY' })), [], 'ich'), keep: rows.keep };
    const before = performance.now();
    expect(laterEnd(daily, '2027-01-10')).toBeNull();
    expect(performance.now() - before).toBeLessThan(300);
    expect(agenda(rows, '2026-12-24', '2027-01-10').map((d) => d.day)).toEqual(['2026-12-31']);
  });
});
