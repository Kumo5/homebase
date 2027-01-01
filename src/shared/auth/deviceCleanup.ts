import { deleteDatabase } from '@/shared/db/database';
import { finishLeavingPush, leavePush } from '@/shared/push/push';

/**
 * Wann verschwinden die lokalen Daten eines Kontos? (docs/SYNC.md Abschnitt 8, Entscheidung 2026-12-22)
 * NUR bei bewusstem Abmelden oder wenn der Server bestätigt, dass das Konto gelöscht ist. Eine abgelaufene oder
 * ungültige Sitzung löscht nie etwas: Die App merkt sich das Konto (LAST_USER_KEY), bleibt mit den lokalen Daten
 * benutzbar und bittet um eine neue Anmeldung.
 *
 * logout() merkt das Konto VOR dem Abmelden zum Löschen vor (WIPE_KEY) und streicht die Vormerkung danach. Wird die
 * App dazwischen geschlossen, holt der nächste Start das Löschen nach.
 * LEFTOVER_KEY: Daten eines Kontos mit abgelaufener Sitzung, während sich ein ANDERES Konto angemeldet hat. Sie
 * bleiben liegen, und die Anmeldeseite bietet das Löschen an.
 */

export type RememberedUser = { id: string; email: string | null };

type StoredNotice = 'deleted' | 'gone';
/** Hinweis auf der Anmeldeseite. `_wiping`: Die Daten auf diesem Gerät sind noch nicht (ganz) gelöscht */
export type LoginNotice = 'deleted' | 'deleted_wiping' | 'gone' | 'gone_wiping' | 'leftover';

const NOTICE_KEY = 'homebase.loginNotice';
const LEFTOVER_KEY = 'homebase.leftover';
const WIPE_KEY = 'homebase.wipe';
const LAST_USER_KEY = 'homebase.lastUser';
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

/* ---------- Zuletzt angemeldetes Konto ---------- */

/** Konto, dessen Sitzung ohne bewusstes Abmelden geendet hat (sonst null) */
export function readLastUser(): RememberedUser | null {
  try {
    const parsed = JSON.parse(localStorage.getItem(LAST_USER_KEY) ?? 'null') as Partial<RememberedUser> | null;
    if (typeof parsed?.id !== 'string' || readIds(WIPE_KEY).includes(parsed.id)) return null;
    return { id: parsed.id, email: typeof parsed.email === 'string' ? parsed.email : null };
  } catch {
    return null;
  }
}

function forgetLastUser(userId: string): void {
  try {
    if (readLastUser()?.id === userId) localStorage.removeItem(LAST_USER_KEY);
  } catch {
    // siehe oben
  }
}

/* ---------- Hinweis auf der Anmeldeseite ---------- */

export function readLoginNotice(): LoginNotice | null {
  let value: string | null = null;
  try {
    value = sessionStorage.getItem(NOTICE_KEY);
  } catch {
    // siehe oben
  }
  if (value === 'deleted' || value === 'gone') return readIds(WIPE_KEY).length ? `${value}_wiping` : value;
  return readIds(LEFTOVER_KEY).length ? 'leftover' : null;
}

export function setLoginNotice(value: StoredNotice): void {
  try {
    sessionStorage.setItem(NOTICE_KEY, value);
  } catch {
    // ohne Speicher fehlt nur der Hinweis
  }
  changed();
}

/** Nach dem Anmelden: Konto merken, Hinweis und Vormerkungen DIESES Kontos wegräumen */
export function rememberSignIn(user: RememberedUser): void {
  const previous = readLastUser();
  if (previous && previous.id !== user.id) addId(LEFTOVER_KEY, previous.id);
  try {
    sessionStorage.removeItem(NOTICE_KEY);
    localStorage.setItem(LAST_USER_KEY, JSON.stringify({ id: user.id, email: user.email }));
  } catch {
    // ohne Speicher gibt es auch keine Sitzung zu überbrücken
  }
  removeId(LEFTOVER_KEY, user.id);
  removeId(WIPE_KEY, user.id);
}

/* ---------- Löschen ---------- */

/** Vor dem gewollten Abmelden aufrufen, danach `wipeDevice` */
export function markForWipe(userId: string): void {
  forgetLastUser(userId);
  addId(WIPE_KEY, userId);
}

/** Löscht die lokalen Daten eines Kontos und alle Vormerkungen dazu. Scheitert es, bleibt es vorgemerkt. */
export async function wipeDevice(userId: string): Promise<void> {
  markForWipe(userId);
  // Auch nach abgelaufener Sitzung: Auf dem Server kann sie noch gelten, dann kämen weiter Meldungen. Das Löschen wartet nicht darauf,
  // sonst könnte sich inzwischen dasselbe Konto wieder anmelden
  const left = leavePush(userId).catch(() => undefined);
  await deleteDatabase(userId);
  removeId(LEFTOVER_KEY, userId);
  removeId(WIPE_KEY, userId);
  await left;
}

/** Beim Start: unterbrochenes Löschen nachholen (nicht für das gerade angemeldete Konto) */
export async function finishPendingWipes(signedInId: () => string | null): Promise<void> {
  void finishLeavingPush().catch(() => undefined);
  for (const id of readIds(WIPE_KEY)) if (id !== signedInId()) await wipeDevice(id);
}

/** „Daten auf diesem Gerät löschen“ auf der Anmeldeseite */
export async function removeLeftover(): Promise<void> {
  for (const id of readIds(LEFTOVER_KEY)) await wipeDevice(id);
}
