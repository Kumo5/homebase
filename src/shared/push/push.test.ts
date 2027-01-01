import { beforeEach, describe, expect, it, vi } from 'vitest';
import workerCode from '../../../public/push-sw.js?raw';
import { finishLeavingPush, leavePush, pushState, refreshPush, setPushDetailed, turnPushOff, turnPushOn } from './push';

const KEY = new Uint8Array(65).fill(7);
const calls: string[] = [];
let rpcFails = false;
let keyGate: Promise<void> | undefined;
let stuck = false;
let hang = false;
vi.mock('@/shared/supabase/client', () => ({
  getSupabase: () => ({
    functions: { invoke: async () => (await keyGate, { data: { key: btoa(String.fromCharCode(...KEY)) }, error: null }) },
    rpc: async (name: string, args: { p_detailed?: boolean }) => {
      calls.push(name + (args.p_detailed === undefined ? '' : `:${args.p_detailed}`));
      return rpcFails ? { data: null, error: { message: 'x', code: 'XX000' }, status: 500 } : { data: null, error: null, status: 204 };
    },
  }),
}));

type Sub = { options: { applicationServerKey: ArrayBuffer }; unsubscribe: () => Promise<boolean>; toJSON: () => object };
let sub: Sub | null;
let permission: NotificationPermission;
let answer: NotificationPermission;
const makeSub = (key: Uint8Array): Sub => ({
  options: { applicationServerKey: new Uint8Array(key).buffer },
  unsubscribe: async () => (calls.push('unsubscribe'), stuck ? false : ((sub = null), true)),
  toJSON: () => ({ endpoint: 'https://fcm.googleapis.com/x', keys: { p256dh: 'p', auth: 'a' } }),
});

beforeEach(() => {
  calls.length = 0;
  rpcFails = false;
  keyGate = undefined;
  stuck = false;
  hang = false;
  sub = null;
  permission = 'default';
  answer = 'granted';
  const store = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) });
  const worker = { pushManager: { getSubscription: async () => sub, subscribe: async () => (calls.push('subscribe'), hang ? new Promise(() => undefined) : (sub = makeSub(KEY))) } };
  vi.stubGlobal('navigator', { onLine: true, userAgent: 'x', maxTouchPoints: 0, serviceWorker: { ready: Promise.resolve(worker), getRegistration: async () => worker } });
  const Notification = { get permission() { return permission; }, requestPermission: async () => (permission = answer) };
  vi.stubGlobal('Notification', Notification);
  vi.stubGlobal('window', { PushManager: {}, Notification, setTimeout: (run: () => void, ms: number) => setTimeout(run, ms), matchMedia: () => ({ matches: false }) });
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

describe('Meldungen auf diesem Gerät', () => {
  it('schaltet ein (kurz) und wieder aus', async () => {
    await turnPushOn('kim');
    expect(calls).toEqual(['subscribe', 'push_register:false']);
    expect(pushState('kim')).toEqual({ state: 'on', detailed: false });
    expect(pushState('alex').state).toBe('off');
    await turnPushOff();
    expect(calls.slice(2).sort()).toEqual(['push_unregister', 'unsubscribe']);
    expect(pushState('kim').state).toBe('off');
  });

  it('bleibt aus, wenn die Erlaubnis fehlt oder der Server ablehnt', async () => {
    answer = 'denied';
    await turnPushOn('kim');
    expect(calls).toEqual([]);
    expect(pushState('kim').state).toBe('blocked');
    answer = 'granted';
    rpcFails = true;
    await expect(turnPushOn('kim')).rejects.toThrow('push.error.server');
    expect(sub).toBeNull();
    expect(pushState('kim').state).toBe('off');
  });

  it('erneuert beim Start und ersetzt eine Adresse mit fremdem Schlüssel', async () => {
    await refreshPush('kim');
    expect(calls).toEqual([]);
    await turnPushOn('kim');
    sub = makeSub(new Uint8Array(65).fill(1));
    calls.length = 0;
    await refreshPush('kim');
    expect(calls).toEqual(['unsubscribe', 'subscribe', 'push_register:false']);
  });

  it('endet beim Abmelden, auch ohne Internet, und beim Kontowechsel', async () => {
    await turnPushOn('kim');
    await leavePush('alex');
    expect(sub).not.toBeNull();
    (navigator as { onLine: boolean }).onLine = false;
    await leavePush('kim');
    expect(sub).toBeNull();
    (navigator as { onLine: boolean }).onLine = true;
    await turnPushOn('kim');
    await refreshPush('alex');
    expect(sub).toBeNull();
    expect(pushState('kim').state).toBe('off');
  });
});

describe('Nur der letzte Wunsch zählt', () => {
  const hold = () => {
    let go!: () => void;
    keyGate = new Promise((done) => (go = done));
    return go;
  };

  it('Ausschalten und Abmelden gewinnen gegen ein laufendes Eintragen', async () => {
    for (const end of [turnPushOff, () => leavePush('kim')]) {
      await turnPushOn('kim');
      const go = hold();
      const start = refreshPush('kim');
      const off = end();
      go();
      await Promise.all([start, off]);
      expect(sub).toBeNull();
      expect(pushState('kim').state).toBe('off');
      keyGate = undefined;
    }
  });

  it('„Kurz“ wird nicht von einem älteren „Ausführlich“ überholt', async () => {
    await turnPushOn('kim');
    await setPushDetailed('kim', true);
    calls.length = 0;
    const go = hold();
    const start = refreshPush('kim');
    const short = setPushDetailed('kim', false);
    go();
    await Promise.all([start, short]);
    expect(calls).toEqual(['push_register:false']);
    expect(pushState('kim').detailed).toBe(false);
  });

  it('ein Browser, der nie antwortet, sperrt den nächsten Versuch nicht', async () => {
    vi.useFakeTimers();
    try {
      hang = true;
      const first = turnPushOn('kim').catch((error: unknown) => error);
      await vi.advanceTimersByTimeAsync(21_000);
      expect(await first).toBeInstanceOf(Error);
      hang = false;
      await turnPushOn('kim');
      expect(pushState('kim').state).toBe('on');
    } finally {
      vi.useRealTimers();
    }
  });

  it('holt ein gescheitertes Beenden beim nächsten Start nach', async () => {
    await turnPushOn('kim');
    stuck = true;
    await leavePush('kim');
    expect(pushState('kim').state).toBe('off');
    expect(sub).not.toBeNull();
    stuck = false;
    await finishLeavingPush();
    expect(sub).toBeNull();
  });
});

describe('Service Worker (public/push-sw.js)', () => {
  const APP = 'https://kumo5.github.io/homebase/';
  type Shown = { data: { url: string }; tag?: string };
  function start(windows: object[] = []) {
    const on: Record<string, (event: object) => void> = {};
    const shown: [string, Shown][] = [];
    const openWindow = vi.fn(async () => undefined);
    const self = {
      location: { href: `${APP}sw.js` },
      registration: { showNotification: async (title: string, options: Shown) => void shown.push([title, options]) },
      clients: { matchAll: async () => windows, openWindow },
      addEventListener: (name: string, run: (event: object) => void) => (on[name] = run),
    };
    new Function('self', workerCode)(self);
    const fire = async (name: string, event: object) => {
      let done: Promise<unknown> = Promise.resolve();
      on[name]!({ ...event, waitUntil: (p: Promise<unknown>) => (done = p) });
      await done;
    };
    return { fire, shown, openWindow };
  }

  it('zeigt die Meldung und führt nie aus der App hinaus', async () => {
    const { fire, shown } = start();
    await fire('push', { data: { json: () => ({ notification: { title: 'Dein Tag', body: 'x', tag: 't', navigate: `${APP}#/heute` } }) } });
    await fire('push', { data: { json: () => ({ notification: { title: 'x', navigate: `${APP}../andere-app/` } }) } });
    await fire('push', { data: { json: () => JSON.parse('kaputt') } });
    expect(shown.map(([title, o]) => [title, o.data.url])).toEqual([['Dein Tag', `${APP}#/heute`], ['x', APP], ['Homebase', APP]]);
  });

  it('holt beim Antippen die offene App nach vorn, sonst öffnet sie', async () => {
    const note = { close: () => undefined, data: { url: `${APP}#/heute` } };
    const window = { url: `${APP}#/notizen`, focus: async () => undefined, postMessage: vi.fn() };
    const running = start([window]);
    await running.fire('notificationclick', { notification: note });
    expect(window.postMessage).toHaveBeenCalledWith({ type: 'homebase-open', url: `${APP}#/heute` });
    expect(running.openWindow).not.toHaveBeenCalled();
    const closed = start([{ url: 'https://kumo5.github.io/andere-app/' }]);
    await closed.fire('notificationclick', { notification: note });
    expect(closed.openWindow).toHaveBeenCalledWith(`${APP}#/heute`);
  });
});
