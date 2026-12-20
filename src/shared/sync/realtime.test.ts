import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRealtimeSignals, sessionIdFromToken, type HouseholdSignal, type SignalAdapter } from './realtime';

function fakeAdapter(own: string | null = 'meine-sitzung') {
  const listeners = new Map<string, (s: HouseholdSignal) => void>();
  const opened: string[] = [];
  const closed: string[] = [];
  const dead = new Set<string>();
  const adapter: SignalAdapter = {
    open(id, onSignal) {
      opened.push(id);
      listeners.set(id, onSignal);
      return {
        close() {
          closed.push(id);
          listeners.delete(id);
        },
        isAlive: () => !dead.has(id),
      };
    },
    ownSessionId: async () => {
      if (own === 'fehler') throw new Error('keine Sitzung');
      return own;
    },
  };
  const send = async (id: string, signal: HouseholdSignal) => {
    listeners.get(id)?.(signal);
    await Promise.resolve();
    await Promise.resolve();
  };
  return { adapter, opened, closed, send, dead };
}

describe('Realtime-Signale (Phase 7d)', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('öffnet je Haushalt einen Kanal und passt sie an geänderte Mitgliedschaften an', async () => {
    const fake = fakeAdapter();
    let ids = ['h1', 'h2'];
    const signals = createRealtimeSignals({ adapter: fake.adapter, getHouseholdIds: async () => ids, onSignal: () => {} });
    await signals.refresh();
    expect(signals.openHouseholds().sort()).toEqual(['h1', 'h2']);

    ids = ['h2', 'h3'];
    await signals.refresh();
    expect(signals.openHouseholds().sort()).toEqual(['h2', 'h3']);
    expect(fake.closed).toEqual(['h1']);
    expect(fake.opened).toEqual(['h1', 'h2', 'h3']); // h2 nicht doppelt geöffnet
  });

  it('bündelt viele Signale zu einem Sync-Anstoß', async () => {
    const fake = fakeAdapter();
    const onSignal = vi.fn();
    const signals = createRealtimeSignals({ adapter: fake.adapter, getHouseholdIds: async () => ['h1'], onSignal, delayMs: 1000 });
    await signals.refresh();
    await fake.send('h1', { t: 'items', s: 'andere' });
    await fake.send('h1', { t: 'shopping_list_entries', s: 'andere' });
    vi.advanceTimersByTime(500);
    await fake.send('h1', { t: 'items', s: 'andere' });
    expect(onSignal).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1000);
    expect(onSignal).toHaveBeenCalledTimes(1);
  });

  it('überspringt das Echo der eigenen Änderungen, reagiert aber auf andere Geräte desselben Kontos', async () => {
    const fake = fakeAdapter('meine-sitzung');
    const onSignal = vi.fn();
    const signals = createRealtimeSignals({ adapter: fake.adapter, getHouseholdIds: async () => ['h1'], onSignal });
    await signals.refresh();
    await fake.send('h1', { t: 'items', s: 'meine-sitzung' });
    vi.advanceTimersByTime(2000);
    expect(onSignal).not.toHaveBeenCalled();
    await fake.send('h1', { t: 'items', s: 'zweites-geraet' });
    await fake.send('h1', { t: 'items' }); // ohne Sitzung (z. B. Serverfunktion): trotzdem anstoßen
    vi.advanceTimersByTime(2000);
    expect(onSignal).toHaveBeenCalledTimes(1);
  });

  it('schließt im Hintergrund alle Kanäle, ignoriert Nachzügler und öffnet sie beim nächsten Abgleich wieder', async () => {
    const fake = fakeAdapter();
    const onSignal = vi.fn();
    const signals = createRealtimeSignals({ adapter: fake.adapter, getHouseholdIds: async () => ['h1'], onSignal });
    await signals.refresh();
    await fake.send('h1', { t: 'items', s: 'andere' });
    signals.pause();
    vi.advanceTimersByTime(2000);
    expect(onSignal).not.toHaveBeenCalled(); // wartender Anstoß verworfen (beim Sichtbarwerden synct der Scheduler)
    expect(signals.openHouseholds()).toEqual([]);
    await signals.refresh();
    expect(signals.openHouseholds()).toEqual(['h1']);
  });

  it('öffnet nach stop() nichts mehr, auch wenn ein Abgleich noch lief', async () => {
    const fake = fakeAdapter();
    let release: (ids: string[]) => void = () => {};
    const signals = createRealtimeSignals({
      adapter: fake.adapter,
      getHouseholdIds: () => new Promise((resolve) => (release = resolve)),
      onSignal: () => {},
    });
    const pending = signals.refresh();
    signals.stop();
    release(['h1']);
    await pending;
    await signals.refresh();
    expect(fake.opened).toEqual([]);
  });

  it('öffnet einen vom Server geschlossenen Kanal beim nächsten Abgleich neu', async () => {
    const fake = fakeAdapter();
    const signals = createRealtimeSignals({ adapter: fake.adapter, getHouseholdIds: async () => ['h1'], onSignal: () => {} });
    await signals.refresh();
    fake.dead.add('h1');
    await signals.refresh();
    expect(fake.closed).toEqual(['h1']);
    expect(fake.opened).toEqual(['h1', 'h1']);
  });

  it('übernimmt bei zwei überlappenden Abgleichen nur den neueren', async () => {
    const fake = fakeAdapter();
    const releases: ((ids: string[]) => void)[] = [];
    const signals = createRealtimeSignals({
      adapter: fake.adapter,
      getHouseholdIds: () => new Promise((resolve) => releases.push(resolve)),
      onSignal: () => {},
    });
    const older = signals.refresh();
    const newer = signals.refresh();
    releases[1]?.(['neu']);
    await newer;
    releases[0]?.(['alt']);
    await older;
    expect(signals.openHouseholds()).toEqual(['neu']);
  });

  it('verwirft nach stop() einen schon wartenden Anstoß', async () => {
    const fake = fakeAdapter();
    const onSignal = vi.fn();
    const signals = createRealtimeSignals({ adapter: fake.adapter, getHouseholdIds: async () => ['h1'], onSignal });
    await signals.refresh();
    await fake.send('h1', { t: 'items', s: 'andere' });
    signals.stop();
    vi.advanceTimersByTime(5000);
    expect(onSignal).not.toHaveBeenCalled();
  });

  it('stößt trotzdem an, wenn die eigene Sitzung nicht lesbar ist', async () => {
    const fake = fakeAdapter('fehler');
    const onSignal = vi.fn();
    const signals = createRealtimeSignals({ adapter: fake.adapter, getHouseholdIds: async () => ['h1'], onSignal });
    await signals.refresh();
    await fake.send('h1', { t: 'items', s: 'andere' });
    await Promise.resolve();
    vi.advanceTimersByTime(2000);
    expect(onSignal).toHaveBeenCalledTimes(1);
  });

  it('liest die session_id aus dem Zugangs-Token', () => {
    const payload = btoa(JSON.stringify({ sub: 'u', session_id: 'abc-123' })).replace(/=+$/, '');
    expect(sessionIdFromToken(`kopf.${payload}.signatur`)).toBe('abc-123');
    expect(sessionIdFromToken('kaputt')).toBeNull();
    expect(sessionIdFromToken(null)).toBeNull();
  });
});
