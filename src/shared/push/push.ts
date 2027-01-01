import { AppError, reportError } from '@/shared/errors/errors';
import type { TextKey } from '@/shared/i18n';
import { isAppleMobile, isStandalone } from '@/shared/pwa/platform';
import { getSupabase } from '@/shared/supabase/client';
import { callRpc } from '@/shared/sync/rpc';
import { TransportError } from '@/shared/sync/types';
import { forgetPushSettings } from './settings';

/**
 * Meldungen auf diesem Gerät (Block H, docs/ARCHITEKTUR.md „Benachrichtigungen“). Der Server merkt sich die Adresse des Geräts je Sitzung und gibt
 * sie nicht wieder heraus; ob es hier eingeschaltet ist, steht deshalb zusätzlich im Gerät.
 */

const KEY = 'homebase.push';
/** `user`: Nach einem Kontowechsel gilt die Einstellung des anderen nicht mit. Leer = abgemeldet, der Empfang ließ sich aber noch nicht beenden */
type Device = { user: string; detailed: boolean };

/** `install`: Apple erlaubt Meldungen nur der App vom Home-Bildschirm. `blocked`: im Gerät oder Browser gesperrt */
export type PushState = 'unsupported' | 'install' | 'blocked' | 'off' | 'on';

function readDevice(): Device | null {
  try {
    const stored = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Device> | null;
    return typeof stored?.user === 'string' ? { user: stored.user, detailed: stored.detailed === true } : null;
  } catch {
    return null;
  }
}

function writeDevice(device: Device | null): void {
  try {
    if (device) localStorage.setItem(KEY, JSON.stringify(device));
    else localStorage.removeItem(KEY);
  } catch {
    // ohne Speicher steht hier „aus“, abschalten geht dann im Gerät
  }
}

export function pushState(userId: string): { state: PushState; detailed: boolean } {
  const device = readDevice();
  const detailed = device?.user === userId && device.detailed;
  const of = (state: PushState) => ({ state, detailed });
  if (!('serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window)) {
    return of(isAppleMobile(navigator.userAgent, navigator.maxTouchPoints) && !isStandalone() ? 'install' : 'unsupported');
  }
  if (Notification.permission === 'denied') return of('blocked');
  return of(Notification.permission === 'granted' && device?.user === userId ? 'on' : 'off');
}

const wait = (ms: number) => new Promise<null>((done) => window.setTimeout(() => done(null), ms));

/** Keine Anfrage darf die Knöpfe ewig sperren */
const ANSWER_MS = 20_000;
async function inTime<T>(answer: PromiseLike<T>): Promise<T> {
  const late = Symbol('late');
  const first = await Promise.race([answer, wait(ANSWER_MS).then(() => late)]);
  if (first === late) throw new AppError('push.error.server');
  return first as T;
}

/**
 * Nur der letzte Wunsch zählt: Wer ausschaltet, während sich das Gerät noch einträgt, soll danach nicht doch wieder Meldungen bekommen.
 * `wish` steigt mit jedem Wunsch, `running` ist der laufende Eintrag.
 */
let wish = 0;
let running: Promise<unknown> = Promise.resolve();

function enqueue(job: (current: () => boolean) => Promise<void>): Promise<void> {
  const mine = wish;
  const current = () => mine === wish;
  const result = running.then(() => (current() ? job(current) : undefined));
  running = result.catch(() => undefined);
  return result;
}

/** Laufendes Eintragen abbrechen und kurz darauf warten */
async function stopRunning(): Promise<void> {
  wish++;
  await Promise.race([running, wait(3000)]);
}

const MESSAGES: Record<string, TextKey> = {
  not_ready: 'push.error.notReady',
  device_gone: 'push.error.deviceGone',
  not_delivered: 'push.error.notDelivered',
  not_signed_in: 'push.error.signIn',
  second_factor_required: 'push.error.signIn',
};

async function askServer<T>(action: 'key' | 'test'): Promise<T> {
  const { data, error } = await inTime(getSupabase().functions.invoke<T>('homebase-push', { body: { action } }));
  if (!error && data) return data;
  const response = (error as { context?: unknown } | null)?.context;
  if (!(response instanceof Response)) throw new AppError('push.error.offline');
  const body = (await response.json().catch(() => null)) as { error?: string } | null;
  throw new AppError(MESSAGES[body?.error ?? ''] ?? 'push.error.server');
}

const bytesOf = (base64url: string) => Uint8Array.from(atob(base64url.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const sameBytes = (a: ArrayBuffer | null, b: Uint8Array) => !a || (a.byteLength === b.length && new Uint8Array(a).every((value, i) => value === b[i]));

/** Dieses Gerät beim Server eintragen. Mehrfach aufrufen schadet nicht: Derselbe Eintrag wird erneuert */
async function register(userId: string, detailed: boolean, current: () => boolean): Promise<void> {
  if (!navigator.onLine) throw new AppError('push.error.offline');
  const worker = await Promise.race([navigator.serviceWorker.ready, wait(10_000)]);
  if (!worker) throw new AppError('push.error.server');
  const key = bytesOf((await askServer<{ key: string }>('key')).key);
  let subscription = await inTime(worker.pushManager.getSubscription());
  if (!current()) return;
  // Mit einem anderen Schlüssel angelegt: Der Server könnte dorthin nichts schicken
  if (subscription && !sameBytes(subscription.options.applicationServerKey, key)) {
    await inTime(subscription.unsubscribe());
    subscription = null;
  }
  try {
    subscription ??= await inTime(worker.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }));
  } catch (error) {
    throw new AppError('push.error.browser', { cause: error });
  }
  if (!current()) return;
  const { endpoint, keys } = subscription.toJSON();
  try {
    await inTime(callRpc('push_register', { p_endpoint: endpoint, p_p256dh: keys?.p256dh, p_auth: keys?.auth, p_detailed: detailed }));
  } catch (error) {
    if (error instanceof AppError) throw error;
    // 23514: Adresse eines Push-Dienstes, den der Server nicht kennt
    const code = error instanceof TransportError ? error.code : undefined;
    throw new AppError(code === '23514' ? 'push.error.browser' : error instanceof TransportError && error.kind === 'auth' ? 'push.error.signIn' : 'push.error.server', { cause: error });
  }
  if (current()) writeDevice({ user: userId, detailed });
}

/** Muss direkt auf einen Tipp folgen, sonst fragt das Gerät nicht nach der Erlaubnis */
export async function turnPushOn(userId: string): Promise<void> {
  if ((await Notification.requestPermission()) !== 'granted') return;
  try {
    await setPushDetailed(userId, false);
  } catch (error) {
    if (readDevice()?.user !== userId) await endSubscription();
    throw error;
  }
}

export function setPushDetailed(userId: string, detailed: boolean): Promise<void> {
  wish++;
  return enqueue((current) => register(userId, detailed, current));
}

/** Beendet den Empfang im Browser und räumt Angezeigtes weg; geht meist auch ohne Internet */
async function endSubscription(): Promise<boolean> {
  const end = async () => {
    const worker = await navigator.serviceWorker?.getRegistration();
    const subscription = await worker?.pushManager?.getSubscription();
    const ended = !subscription || (await subscription.unsubscribe());
    void worker?.getNotifications?.().then((all) => all.forEach((shown) => shown.close()), () => undefined);
    return ended;
  };
  return Boolean(await Promise.race([end().catch(() => false), wait(3000)]));
}

export async function turnPushOff(): Promise<void> {
  await stopRunning();
  const [ended, removed] = await Promise.all([endSubscription(), Promise.race([callRpc('push_unregister', {}).then(() => true, () => false), wait(5000)])]);
  // Eins von beidem genügt: Ohne Empfang im Browser kommt nichts an, ohne Eintrag schickt der Server nichts
  if (!ended && !removed) throw new AppError('push.error.offline');
  writeDevice(null);
}

/**
 * Vor dem Abmelden und beim Löschen der Daten eines Kontos. Der Eintrag auf dem Server verschwindet mit der Sitzung; der Empfang endet hier auch ohne
 * Internet. Auch ohne Notiz im Gerät: Sie kann gefehlt haben.
 */
export async function leavePush(userId: string): Promise<void> {
  forgetPushSettings(userId);
  const device = readDevice();
  if (device && device.user !== userId) return;
  await stopRunning();
  writeDevice((await endSubscription()) ? null : { user: '', detailed: false });
}

/** Beim Start, auch auf der Anmeldeseite: Was beim Abmelden nicht geklappt hat, nachholen */
export async function finishLeavingPush(): Promise<void> {
  if (readDevice()?.user === '') await leavePush('');
}

/**
 * Beim Start: Browser erneuern die Adresse manchmal von selbst. Gehört der Empfang noch einem anderen Konto, endet er.
 * `onlyMissing` (Rückkehr in die App): nur, wenn die Adresse weg ist, z. B. weil die Erlaubnis zwischendurch gesperrt war.
 */
export async function refreshPush(userId: string, onlyMissing = false): Promise<void> {
  const before = readDevice();
  if (!before) return;
  try {
    if (before.user !== userId) return await leavePush(before.user);
    await enqueue(async (current) => {
      const device = readDevice();
      if (device?.user !== userId || !navigator.onLine || pushState(userId).state !== 'on') return;
      if (onlyMissing && (await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription())) return;
      await register(userId, device.detailed, current);
    });
  } catch (error) {
    reportError(error, 'Benachrichtigungen');
  }
}

/** Trägt das Gerät vorher neu ein: Sonst bliebe ein verlorener Eintrag unbemerkt, und der Test sagte nur „Warte kurz“ */
export async function sendTestPush(userId: string): Promise<void> {
  await setPushDetailed(userId, pushState(userId).detailed);
  await askServer<{ sent: true }>('test');
}
