import { describe, expect, it } from 'vitest';
import type { HouseholdMember } from '@/shared/household/households';
import { calendarTasks } from './calendar';
import { completionId } from './due';
import type { CompletionRow, TaskRow } from './tables';
import { openTasks, toTaskViews } from './views';

const TODAY = '2026-12-24';
const person = (id: string, patch: Partial<HouseholdMember> = {}): HouseholdMember => ({ id, role: 'member', former: false, name: id, isMe: false, nameMissing: false, ...patch });
const members = [person('kim', { isMe: true, role: 'owner' }), person('alex'), person('gast', { role: 'guest' })];
let counter = 0;
const task = (title: string, due_on: string | null, patch: Partial<TaskRow> = {}) =>
  ({
    id: `00000000-0000-4000-8000-${String(++counter).padStart(12, '0')}`,
    title,
    due_on,
    due_time: null,
    recurrence: null,
    repeat_mode: null,
    rotation: null,
    assigned_to: null,
    category_id: null,
    visibility: 'household',
    created_by: 'ich',
    created_at: '2026-12-01T00:00:00Z',
    deleted_at: null,
    moved_to_private: false,
    ...patch,
  }) as unknown as TaskRow;

const shown = (tasks: TaskRow[], from: string, to: string, completions: CompletionRow[] = []) =>
  calendarTasks({ open: openTasks(toTaskViews(tasks, completions, members, 'ich')), members, completions }, from, to, TODAY).map(
    (e) => `${e.day} ${e.task.title}${e.preview ? ' (Vorschau)' : ''}${e.overdue ? ' (überfällig)' : ''}${e.task.assignee ? ` ${e.task.assignee.id}` : ''}`,
  );

describe('Aufgaben im Kalender', () => {
  it('stehen am Termin, Überfälliges heute, ohne Termin gar nicht', () => {
    const tasks = [task('Heute', TODAY), task('Alt', '2026-12-20'), task('Später', '2026-12-28'), task('Irgendwann', null)];
    expect(shown(tasks, '2026-12-21', '2026-12-27')).toEqual(['2026-12-24 Alt (überfällig)', '2026-12-24 Heute']);
    expect(shown(tasks, '2026-12-14', '2026-12-20')).toEqual([]);
    expect(shown(tasks, '2026-12-28', '2027-01-03')).toEqual(['2026-12-28 Später']);
  });

  it('spätere Wiederholungen sind Vorschau, fester Rhythmus bleibt auch bei Überfälligem', () => {
    const trash = task('Müll', '2026-12-15', { recurrence: 'FREQ=WEEKLY;INTERVAL=2;BYDAY=TU' });
    expect(shown([trash], '2026-12-21', '2027-01-31')).toEqual(['2026-12-24 Müll (überfällig)', '2026-12-29 Müll (Vorschau)', '2027-01-12 Müll (Vorschau)', '2027-01-26 Müll (Vorschau)']);
    expect(shown([trash], '2027-02-01', '2027-02-28')).toEqual(['2027-02-09 Müll (Vorschau)', '2027-02-23 Müll (Vorschau)']);
  });

  it('monatlich am 31. rutscht nicht auf den 28.', () => {
    const rent = task('Miete', '2026-12-31', { recurrence: 'FREQ=MONTHLY' });
    expect(shown([rent], '2027-02-01', '2027-03-31')).toEqual(['2027-02-28 Miete (Vorschau)', '2027-03-31 Miete (Vorschau)']);
  });

  it('ab Erledigung zählt ab heute, wenn überfällig; Ende der Wiederholung gilt', () => {
    const bath = task('Bad', '2026-12-20', { recurrence: 'FREQ=WEEKLY;UNTIL=20270110', repeat_mode: 'after_done' });
    expect(shown([bath], '2026-12-24', '2027-03-01')).toEqual(['2026-12-24 Bad (überfällig)', '2026-12-31 Bad (Vorschau)', '2027-01-07 Bad (Vorschau)']);
  });

  it('reihum: die Vorschau nennt, wer dann dran ist, auch mitten im Verlauf', () => {
    const kitchen = task('Küche', TODAY, { recurrence: 'FREQ=WEEKLY', rotation: ['kim', 'gast', 'alex'], assigned_to: 'kim' });
    expect(shown([kitchen], TODAY, '2027-01-07')).toEqual(['2026-12-24 Küche kim', '2026-12-31 Küche (Vorschau) alex', '2027-01-07 Küche (Vorschau) kim']);
    expect(shown([kitchen], '2027-01-01', '2027-01-14')).toEqual(['2027-01-07 Küche (Vorschau) kim', '2027-01-14 Küche (Vorschau) alex']);
  });

  it('schon abgehakte spätere Termine fehlen in der Vorschau, reihum geht es danach richtig weiter', () => {
    const row = task('Küche', TODAY, { recurrence: 'FREQ=WEEKLY', rotation: ['kim', 'alex'], assigned_to: 'kim' });
    const done = { id: completionId(row.id, '2026-12-31'), task_id: row.id, due_on: '2026-12-31', completed_at: '2026-12-30T10:00:00Z', assigned_to: 'alex', completed_by: 'alex', deleted_at: null } as unknown as CompletionRow;
    expect(shown([row], TODAY, '2027-01-14', [done])).toEqual(['2026-12-24 Küche kim', '2027-01-07 Küche (Vorschau) kim', '2027-01-14 Küche (Vorschau) alex']);
  });

  it('Vorschau reicht ein Jahr voraus; tägliche bleiben schnell; fremdes Privates fehlt', () => {
    const daily = task('Täglich', TODAY, { recurrence: 'FREQ=DAILY', repeat_mode: 'after_done' });
    const before = performance.now();
    expect(shown([daily], '2030-01-01', '2030-01-31')).toEqual([]);
    expect(shown([daily], TODAY, '2027-12-31')).toHaveLength(367);
    expect(performance.now() - before).toBeLessThan(500);
    expect(shown([task('Geheim', TODAY, { visibility: 'private', created_by: 'andere' })], TODAY, TODAY)).toEqual([]);
  });
});
