import { expect, it, vi } from 'vitest';
import { cachedPushSettings, loadPushSettings, PUSH_DEFAULTS } from './settings';

const asked: string[] = [];
vi.mock('@/shared/supabase/client', () => ({ getSupabase: () => ({}) }));
vi.mock('@/shared/sync/rpc', () => ({
  selectOnline: async (_table: string, columns: string) => {
    asked.push(columns);
    return [{ daily_on: false, daily_time: '06:30:00', muted_kinds: [], muted_households: [], news_on: false, quiet_on: true, quiet_from: '21:30:00', quiet_to: '08:00:00' }];
  },
}));

it('behält im Gerät Gemerktes von vor der Ruhezeit und liest alle Spalten', async () => {
  const store = new Map([['homebase.pushSettings', JSON.stringify({ user: 'kim', settings: { daily_on: false, daily_time: '06:00', muted_kinds: ['tasks'], muted_households: [] } })]]);
  vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) });
  expect(cachedPushSettings('kim')).toEqual({ ...PUSH_DEFAULTS, daily_on: false, daily_time: '06:00', muted_kinds: ['tasks'] });
  expect(await loadPushSettings('kim')).toMatchObject({ daily_time: '06:30', news_on: false, quiet_from: '21:30', quiet_to: '08:00' });
  expect(asked[0]!.split(', ').sort()).toEqual(['daily_on', 'daily_time', 'muted_households', 'muted_kinds', 'news_on', 'quiet_from', 'quiet_on', 'quiet_to']);
  expect(cachedPushSettings('kim').quiet_from).toBe('21:30');
});
