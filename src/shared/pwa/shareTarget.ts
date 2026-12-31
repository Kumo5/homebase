import { SHARE_PARAMS } from './shareParams';

/**
 * Teilen-Menü am Android-Handy (Manifest `share_target`, nur in der installierten App): Der geteilte Text kommt in der Adresse an. Er wird
 * sofort daraus entfernt und in diesem Tab gemerkt, damit er eine Anmeldung übersteht. Abgerufen wird hier nichts.
 */
const KEY = 'homebase:shared';
const MAX = 40000;

type Win = { location: Pick<Location, 'href'>; history: Pick<History, 'replaceState' | 'state'>; sessionStorage: Pick<Storage, 'setItem'> };

/** Vor dem Start der App aufrufen */
export function catchShared(win: Win = window): void {
  const url = new URL(win.location.href);
  const names = Object.values(SHARE_PARAMS);
  if (!names.some((name) => url.searchParams.has(name))) return;
  // Android legt den Link oft in den Text: Die Felder kommen zusammen
  const shared = names.map((name) => url.searchParams.get(name)?.trim()).filter(Boolean).join('\n').slice(0, MAX);
  for (const name of names) url.searchParams.delete(name);
  win.history.replaceState(win.history.state, '', url);
  try {
    if (shared) win.sessionStorage.setItem(KEY, shared);
  } catch {
    // privater Modus: dann öffnet sich nur die App
  }
}

export function hasShared(): boolean {
  try {
    return sessionStorage.getItem(KEY) !== null;
  } catch {
    return false;
  }
}

/** Einmal abholen */
export function takeShared(): string | null {
  try {
    const value = sessionStorage.getItem(KEY);
    sessionStorage.removeItem(KEY);
    return value;
  } catch {
    return null;
  }
}
