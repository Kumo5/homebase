import 'fake-indexeddb/auto';
import { Dexie } from 'dexie';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { countPending, localDbName, openDatabase } from '@/shared/db/database';
import { foundationTables } from '@/shared/household/tables';
import { settleDevice, stateWithoutSession } from './AuthProvider';
import {
  finishPendingWipes,
  markForWipe,
  readLastUser,
  readLoginNotice,
  rememberSignIn,
  removeLeftover,
  setLoginNotice,
  wipeDevice,
} from './deviceCleanup';

function memoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
  };
}

let nr = 0;
let user = { id: '', email: 'a@b.de' as string | null };
beforeEach(() => {
  vi.stubGlobal('localStorage', memoryStorage());
  vi.stubGlobal('sessionStorage', memoryStorage());
  user = { id: `cleanup-${++nr}`, email: 'a@b.de' };
});

/** legt eine lokale Datenbank an und schließt sie */
async function seed(id: string, { rows = 0, files = 0, uploaded = 0 } = {}) {
  const db = openDatabase(id, foundationTables);
  await db.open();
  for (let i = 0; i < rows; i++) await db.table('_outbox').put({ table: 'items', row_id: `i${i}`, attempts: 0 });
  for (let i = 0; i < files + uploaded; i++) await db.table('_files').put({ path: `p${i}`, upload: i < files ? 1 : 0 });
  const count = await countPending(db);
  db.close();
  return count;
}
const exists = (id: string) => Dexie.exists(localDbName(id));

/** App-Start ohne gültige Sitzung: Zustand bestimmen und aufräumen, wie der AuthProvider */
async function startWithoutSession() {
  const state = stateWithoutSession();
  await settleDevice(state, () => null);
  return state;
}

describe('Sitzung abgelaufen oder ungültig (kein bewusstes Abmelden)', () => {
  it.each([
    ['alles übertragen', {}],
    ['Änderungen offen', { rows: 2, files: 1 }],
  ])('%s: Daten bleiben, die App bleibt benutzbar, auch nach mehreren Starts', async (_name, content) => {
    await seed(user.id, content);
    rememberSignIn(user);
    for (let start = 0; start < 3; start++) {
      expect(await startWithoutSession()).toEqual({ status: 'signedIn', user, expired: true });
      expect(await exists(user.id)).toBe(true);
    }
  });

  it('dasselbe Konto meldet sich neu an: Daten bleiben, kein Hinweis', async () => {
    await seed(user.id, { rows: 1 });
    rememberSignIn(user);
    rememberSignIn(user);
    expect(await exists(user.id)).toBe(true);
    expect(readLoginNotice()).toBeNull();
  });

  it('ein anderes Konto meldet sich an: Daten des ersten bleiben, bis jemand sie bewusst löscht', async () => {
    const other = { id: `${user.id}-b`, email: null };
    await seed(user.id, { rows: 1 });
    await seed(other.id);
    rememberSignIn(user);
    rememberSignIn(other);
    expect(await exists(user.id)).toBe(true);
    expect(readLastUser()).toEqual(other);
    markForWipe(other.id);
    await wipeDevice(other.id);
    expect(readLoginNotice()).toBe('leftover');
    expect(await exists(user.id)).toBe(true);
    await removeLeftover();
    expect(await exists(user.id)).toBe(false);
    expect(readLoginNotice()).toBeNull();
  });
});

describe('Bewusst abgemeldet oder Konto nachweislich gelöscht', () => {
  it('lokale Daten verschwinden, die Anmeldeseite erscheint', async () => {
    await seed(user.id, { rows: 1 });
    rememberSignIn(user);
    markForWipe(user.id);
    expect(stateWithoutSession()).toEqual({ status: 'signedOut', user: null });
    await wipeDevice(user.id);
    expect(await exists(user.id)).toBe(false);
    expect(readLastUser()).toBeNull();
  });

  it('App während des Löschens geschlossen: Hinweis bleibt ehrlich, der nächste Start holt es nach', async () => {
    await seed(user.id);
    rememberSignIn(user);
    setLoginNotice('deleted');
    markForWipe(user.id);
    expect(readLoginNotice()).toBe('deleted_wiping');
    await finishPendingWipes(() => user.id); // doch noch angemeldet: nicht anfassen
    expect(await exists(user.id)).toBe(true);
    expect((await startWithoutSession()).status).toBe('signedOut');
    expect(await exists(user.id)).toBe(false);
    expect(readLoginNotice()).toBe('deleted');
  });

  it.each([
    ['angemeldet', false],
    ['mit abgelaufener Sitzung', true],
  ])('unterbrochenes Löschen wird nachgeholt, auch wenn inzwischen ein anderes Konto da ist (%s)', async (_name, expired) => {
    const other = { id: `${user.id}-b`, email: null };
    await seed(user.id, { rows: 1 });
    await seed(other.id, { rows: 1 });
    rememberSignIn(user);
    markForWipe(user.id); // bewusst abgemeldet, App vor dem Löschen geschlossen
    if (expired) rememberSignIn(other);
    await settleDevice({ status: 'signedIn', user: other, expired }, () => (expired ? null : other.id));
    expect(await exists(user.id)).toBe(false);
    expect(await exists(other.id)).toBe(true);
    expect(readLastUser()).toEqual(other);
    expect(readLoginNotice()).toBeNull();
  });

  it('App geschlossen, bevor die Sitzung weg war: angemeldet starten streicht die Vormerkung', async () => {
    await seed(user.id);
    markForWipe(user.id);
    rememberSignIn(user);
    await finishPendingWipes(() => null);
    expect(await exists(user.id)).toBe(true);
  });
});

it('zählt offene Zeilen und Bilder, aber keine schon hochgeladenen', async () => {
  expect(await seed(user.id, { rows: 1, files: 1, uploaded: 3 })).toBe(2);
});
