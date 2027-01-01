import dateFns from '../../../node_modules/date-fns/package.json';
import uuid from '../../../node_modules/uuid/package.json';
import { rolldown } from 'rolldown';
import { describe, expect, it } from 'vitest';
import { completionId } from '@/modules/tasks/data/due';
import { dayMessage, type HouseholdDay } from './day';

const ME = 'ich';
const DAY = '2027-01-12';
const MONDAY = '2027-01-11';
const empty: HouseholdDay = {
  members: [{ id: 'm1', role: 'owner', isMe: true }, { id: 'm2', role: 'member', isMe: false }],
  events: [], changes: [], tasks: [], completions: [], categories: [{ id: 'bad', cleaning_area: true }] as never, duty: null, dishes: [], stock: [], deadlines: [],
};
let n = 0;
const event = (title: string, start_time: string | null, more = {}) =>
  ({ id: `e${++n}`, title, starts_on: DAY, ends_on: DAY, start_time, end_time: null, recurrence: null, participants: [], visibility: 'household', created_by: 'x', deleted_at: null, moved_to_private: false, ...more }) as never;
const task = (title: string, more = {}) =>
  ({ id: `t${++n}`, title, due_on: DAY, due_time: null, recurrence: null, repeat_mode: 'fixed', rotation: null, assigned_to: null, category_id: null, visibility: 'household', created_by: 'x', created_at: String(n).padStart(4, '0'), deleted_at: null, moved_to_private: false, ...more }) as never;
const message = (h: Partial<HouseholdDay>, muted: string[] = [], day = DAY) => dayMessage([{ ...empty, ...h }], ME, day, muted, true);

describe('Täglicher Überblick', () => {
  it('zeigt Titel mit dem Wichtigsten und je Bereich eine Zeile in fester Reihenfolge', () => {
    expect(
      message({
        dishes: ['Gemüsesuppe'],
        tasks: [task('Müll rausbringen'), task('Paket abholen'), task('Altglas wegbringen'), task('Bad putzen', { category_id: 'bad' })],
        events: [event('Elternabend', '18:30:00'), event('Zahnarzt', '09:00:00')],
      }),
    ).toEqual({
      title: 'Dein Tag: 2 Termine · 3 Aufgaben',
      body: '📅 9:00 Zahnarzt, 18:30 Elternabend\n✅ Müll rausbringen +2 weitere\n🧹 Bad putzen\n🍝 Gemüsesuppe',
    });
  });

  it('„Kurz“ verrät nur Zahlen', () => {
    expect(dayMessage([{ ...empty, events: [event('Geheim', null)] }], ME, DAY, [], false)).toEqual({ title: 'Dein Tag: 1 Termin', body: '' });
  });

  it('schweigt, wenn nichts los oder alles abgeschaltet ist', () => {
    expect(message({})).toBeNull();
    expect(message({ dishes: ['Lasagne'] }, ['recipes'])).toBeNull();
  });

  it('bleibt bei vier Zeilen und nennt den Rest mit Anzahl', () => {
    const body = message({
      events: [event('Zahnarzt', '09:00:00')],
      tasks: [task('Paket abholen'), task('Bad putzen', { category_id: 'bad' })],
      dishes: ['Gemüsesuppe'],
      stock: [{ name: 'Joghurt', expires_on: DAY }, { name: 'Milch', expires_on: '2027-01-15' }],
      deadlines: [{ title: 'Handyvertrag', cancel_by: '2027-02-11' }],
    })!.body.split('\n');
    expect(body).toHaveLength(4);
    expect(body[3]).toBe('🍝 Gemüsesuppe · ⏳ 2 · 📄 1');
  });

  it('nennt Ablauf und Kündigungsfrist mit Datum', () => {
    const only = message({ stock: [{ name: 'Milch', expires_on: '2027-01-15' }, { name: 'Joghurt', expires_on: DAY }], deadlines: [{ title: 'Handyvertrag', cancel_by: '2027-02-11' }] });
    expect(only).toEqual({ title: 'Dein Tag: 2 laufen ab · 1 Kündigungsfrist', body: '⏳ Joghurt (heute), Milch (bis 15.1.)\n📄 Handyvertrag (bis 11.2.)' });
  });

  it('nimmt Überfälliges, aber nichts, was anderen zugeteilt oder noch nicht dran ist', () => {
    expect(message({ tasks: [task('Alt', { due_on: '2027-01-02' }), task('Für Kim', { assigned_to: 'm2' }), task('Morgen', { due_on: '2027-01-13' })] })!.body).toBe('✅ Alt');
  });

  it('rechnet mit den Häkchen: Erledigtes fehlt, auch kurz nach Mitternacht Erledigtes zählt zum deutschen Tag', () => {
    const done = (id: string, due_on: string | null, completed_at: string) => ({ id: completionId(id, due_on), task_id: id, due_on, completed_at, assigned_to: null, deleted_at: null }) as never;
    expect(message({ tasks: [task('Einmal', { id: 'a' })], completions: [done('a', null, '2027-01-12T06:00:00')] })).toBeNull();
    // Täglich, heute um 0:30 abgehakt: heute nicht mehr. Gestern abgehakt: heute wieder
    const daily = task('Täglich', { id: 'b', due_on: '2027-01-11', recurrence: 'FREQ=DAILY' });
    expect(message({ tasks: [daily], completions: [done('b', '2027-01-11', '2027-01-12T00:30:00')] })).toBeNull();
    expect(message({ tasks: [daily], completions: [done('b', '2027-01-11', '2027-01-11T23:30:00')] })!.body).toBe('✅ Täglich');
    // Reihum: nach mir ist Kim dran, dann steht es nicht mehr bei mir
    const turns = task('Reihum', { id: 'c', due_on: '2027-01-11', recurrence: 'FREQ=DAILY', rotation: ['m1', 'm2'], assigned_to: 'm1' });
    expect(message({ tasks: [turns] })!.body).toBe('✅ Reihum');
    expect(message({ tasks: [turns], completions: [done('c', '2027-01-11', '2027-01-11T20:00:00')] })).toBeNull();
  });

  it('beachtet Serien und abgesagte Tage', () => {
    const series = event('Training', '18:00:00', { id: 'serie', starts_on: '2027-01-05', ends_on: '2027-01-05', recurrence: 'FREQ=WEEKLY;BYDAY=TU' });
    expect(message({ events: [series] })!.body).toBe('📅 18:00 Training');
    expect(message({ events: [series], changes: [{ event_id: 'serie', original_on: DAY, cancelled: true, deleted_at: null }] as never })).toBeNull();
  });

  it('sagt den Wochendienst nur montags und nur der Person, die dran ist', () => {
    const duty = { active: true, members: ['m1', 'm2'], starts_on: MONDAY, deleted_at: null } as never;
    expect(message({ duty }, [], MONDAY)).toEqual({ title: 'Dein Tag: Wochendienst', body: '🧹 Du hast Wochendienst' });
    expect(message({ duty })).toBeNull();
    expect(message({ duty }, [], '2027-01-18')).toBeNull();
  });

  it('kürzt sehr lange Titel und mischt mehrere Haushalte nach Uhrzeit', () => {
    expect(message({ dishes: ['x'.repeat(200)] })!.body.length).toBeLessThan(90);
    const two = dayMessage([{ ...empty, events: [event('Spät', '20:00:00')] }, { ...empty, events: [event('Früh', '08:00:00')] }], ME, DAY, [], true);
    expect(two!.body).toBe('📅 8:00 Früh, 20:00 Spät');
  });

  it('die gepackte Fassung der Serverfunktion ist aktuell (neu erzeugen: npx --no-install vitest run src/app/push -u)', async () => {
    // Datumsrechnung und IDs holt der Server selbst, in genau der Version der App
    const bundle = await rolldown({ input: 'src/app/push/day.ts', external: ['date-fns', 'uuid'], resolve: { alias: { '@': new URL('../../', import.meta.url).pathname.replace(/^\/(?=[A-Z]:)/i, '').replace(/\/$/, '') } }, treeshake: { moduleSideEffects: false } });
    const { output } = await bundle.generate({ format: 'esm', banner: '// Automatisch gepackt aus src/app/push/day.ts, nicht von Hand ändern (day.test.ts)' });
    const code = output[0].code.replace('"date-fns"', `"npm:date-fns@${dateFns.version}"`).replace('"uuid"', `"npm:uuid@${uuid.version}"`);
    await expect(code).toMatchFileSnapshot('../../../supabase/functions/homebase-push/day.js');
  });
});
