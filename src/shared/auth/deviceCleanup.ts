import { Dexie } from 'dexie';
import { countPending, deleteDatabase, localDbName } from '@/shared/db/database';

/**
 * Lokale Daten nach dem Ende einer Anmeldung (Phase 7e, docs/SYNC.md Abschnitt 8).
 *
 * Gewollt (Abmelden, Konto gelöscht): logout() merkt das Konto VOR dem Abmelden zum Löschen vor (WIPE_KEY) und
 * streicht die Vormerkung danach. Wird die App dazwischen geschlossen, holt der nächste Start das Löschen nach.
 * Andere Tabs sehen die Vormerkung und halten sich heraus.
 *
 * Ungewollt (Sitzung ungültig, z. B. Konto auf einem anderen Gerät gelöscht; der Grund ist nicht mehr feststellbar):
 * - nichts Ungespeichertes: lokale Daten löschen (nach einer neuen Anmeldung lädt die App alles wieder)
 * - noch nicht übertragene Änderungen: behalten (LEFTOVER_KEY), und die Anmeldeseite bietet das Löschen an
 */

type StoredNotice = 'deleted' | 'gone' | 'ended';
/** Hinweis auf der Anmeldeseite. `_wiping`: Die Daten auf diesem Gerät sind noch nicht (ganz) gelöscht */
export type LoginNotice = 'deleted' | 'deleted_wiping' | 'gone' | 'gone_wiping' | 'ended' | 'leftover';

const NOTICE_KEY = 'homebase.loginNotice';
const LEFTOVER_KEY = 'homebase.leftover';
const WIPE_KEY = 'homebase.wipe';
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((l) => l());

export function subscribeLoginNotice(listener: () => void): () => void {
  listeners.add(listener);
  // Änderungen aus anderen Tabs
  window.addEventListener('storage', listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', listener);
  };
}

/* ---------- Vormerkungen (Listen von Konto-IDs im localStorage) ---------- */

function readIds(key: string): string[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(key) ?? '[]');
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

function writeIds(key: string, ids: string[]): void {
  try {
    if (ids.length) localStorage.setItem(key, JSON.stringify(ids));
    else localStorage.removeItem(key);
  } catch {
    // ohne Speicher fehlt nur die Vormerkung
  }
  changed();
}

const addId = (key: string, id: string) => writeIds(key, [...readIds(key).filter((x) => x !== id), id]);
const removeId = (key: string, id: string) => writeIds(key, readIds(key).filter((x) => x !== id));

/* ---------- Hinweis auf der Anmeldeseite ---------- */

export function readLoginNotice(): LoginNotice | null {
  let value: string | null = null;
  try {
    value = sessionStorage.getItem(NOTICE_KEY);
  } catch {
    // siehe oben
  }
  if (value === 'deleted' || value === 'gone') return readIds(WIPE_KEY).length ? `${value}_wiping` : value;
  if (readIds(LEFTOVER_KEY).length) return 'leftover';
  return value === 'ended' ? 'ended' : null;
}

export function setLoginNotice(value: StoredNotice): void {
  try {
    sessionStorage.setItem(NOTICE_KEY, value);
  } catch {
    // ohne Speicher fehlt nur der Hinweis
  }
  changed();
}

/** Nach dem Anmelden: Hinweis und Vormerkungen DIESES Kontos wegräumen. Reste anderer Konten bleiben vorgemerkt. */
export function clearAfterSignIn(userId: string): void {
  try {
    sessionStorage.removeItem(NOTICE_KEY);
  } catch {
    // siehe oben
  }
  removeId(LEFTOVER_KEY, userId);
  removeId(WIPE_KEY, userId);
}

/* ---------- Löschen ---------- */

/** Vor dem gewollten Abmelden aufrufen, danach `wipeDevice` */
export function markForWipe(userId: string): void {
  addId(WIPE_KEY, userId);
}

/** Löscht die lokalen Daten eines Kontos und alle Vormerkungen dazu. Scheitert es, bleibt es vorgemerkt. */
export async function wipeDevice(userId: string): Promise<void> {
  addId(WIPE_KEY, userId);
  await deleteDatabase(userId);
  removeId(LEFTOVER_KEY, userId);
  removeId(WIPE_KEY, userId);
}

/** Beim Start: unterbrochenes Löschen nachholen (nicht für das gerade angemeldete Konto) */
export async function finishPendingWipes(signedInId: () => string | null): Promise<void> {
  for (const id of readIds(WIPE_KEY)) if (id !== signedInId()) await wipeDevice(id);
}

async function countLocalPending(userId: string): Promise<number> {
  // Ohne Versionsangabe öffnet Dexie die vorhandene Datenbank, wie sie ist (keine Umstellung, kein Anlegen)
  const db = new Dexie(localDbName(userId));
  try {
    await db.open();
    return await countPending(db);
  } finally {
    db.close();
  }
}

/**
 * Räumt nach dem Ende einer Anmeldung auf. War es ein gewolltes Abmelden (auch in einem anderen Tab), ist das Konto
 * vorgemerkt und logout() kümmert sich. `stillSignedOut` verhindert Löschen nach schneller Neuanmeldung.
 */
export async function cleanUpAfterForcedSignOut(
  userId: string,
  stillSignedOut: () => boolean,
): Promise<'none' | 'removed' | 'kept'> {
  const handled = () => readIds(WIPE_KEY).includes(userId) || !stillSignedOut();
  if (handled() || !(await Dexie.exists(localDbName(userId)))) return 'none';
  const pending = await countLocalPending(userId);
  if (handled()) return 'none';
  if (pending > 0) {
    addId(LEFTOVER_KEY, userId);
    return 'kept';
  }
  await wipeDevice(userId);
  if (stillSignedOut()) setLoginNotice('ended');
  return 'removed';
}

/** „Daten auf diesem Gerät löschen“ auf der Anmeldeseite */
export async function removeLeftover(): Promise<void> {
  for (const id of readIds(LEFTOVER_KEY)) await wipeDevice(id);
}
