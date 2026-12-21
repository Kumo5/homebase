import 'fake-indexeddb/auto';
import { Dexie } from 'dexie';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { countPending, localDbName, openDatabase } from '@/shared/db/database';
import { foundationTables } from '@/shared/household/tables';
import {
  cleanUpAfterForcedSignOut,
  clearAfterSignIn,
  finishPendingWipes,
  markForWipe,
  readLoginNotice,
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
let userId = '';
beforeEach(() => {
  vi.stubGlobal('localStorage', memoryStorage());
  vi.stubGlobal('sessionStorage', memoryStorage());
  userId = `cleanup-${++nr}`;
});

/** legt eine lokale Datenbank an und schließt sie (wie der DataProvider beim Abmelden) */
async function seed({ rows = 0, files = 0, uploaded = 0 }) {
  const db = openDatabase(userId, foundationTables);
  await db.open();
  for (let i = 0; i < rows; i++) await db.table('_outbox').put({ table: 'items', row_id: `i${i}`, attempts: 0 });
  for (let i = 0; i < files + uploaded; i++) await db.table('_files').put({ path: `p${i}`, upload: i < files ? 1 : 0 });
  const count = await countPending(db);
  db.close();
  return count;
}
const exists = () => Dexie.exists(localDbName(userId));

describe('Unfreiwillig abgemeldet (z. B. Konto auf anderem Gerät gelöscht)', () => {
  it('alles übertragen: lokale Daten verschwinden', async () => {
    expect(await seed({ uploaded: 2 })).toBe(0);
    expect(await cleanUpAfterForcedSignOut(userId, () => true)).toBe('removed');
    expect(await exists()).toBe(false);
    expect(readLoginNotice()).toBe('ended');
  });

  it('nicht übertragene Änderungen oder Bilder: Daten bleiben, die Anmeldeseite weist darauf hin', async () => {
    expect(await seed({ rows: 1, files: 1 })).toBe(2);
    expect(await cleanUpAfterForcedSignOut(userId, () => true)).toBe('kept');
    expect(await exists()).toBe(true);
    expect(readLoginNotice()).toBe('leftover');

    clearAfterSignIn('anderes-konto');
    expect(readLoginNotice()).toBe('leftover');
    await removeLeftover();
    expect(await exists()).toBe(false);
    expect(readLoginNotice()).toBeNull();
  });

  it('dasselbe Konto meldet sich wieder an: Hinweis weg, Daten bleiben', async () => {
    await seed({ rows: 1 });
    await cleanUpAfterForcedSignOut(userId, () => true);
    clearAfterSignIn(userId);
    expect(readLoginNotice()).toBeNull();
    expect(await exists()).toBe(true);
  });

  it('schon wieder angemeldet oder keine Datenbank da: nichts tun, nichts anlegen', async () => {
    await seed({});
    expect(await cleanUpAfterForcedSignOut(userId, () => false)).toBe('none');
    expect(await exists()).toBe(true);
    userId = 'gibt-es-nicht';
    expect(await cleanUpAfterForcedSignOut(userId, () => true)).toBe('none');
    expect(await exists()).toBe(false);
  });

  it('gewolltes Abmelden in einem anderen Tab: heraushalten, kein falscher Hinweis', async () => {
    await seed({ rows: 1 });
    markForWipe(userId);
    expect(await cleanUpAfterForcedSignOut(userId, () => true)).toBe('none');
    await wipeDevice(userId);
    expect(await exists()).toBe(false);
    expect(readLoginNotice()).toBeNull();
  });

  it('Abmelden streicht auch eine Vormerkung „Reste“, die kurz vorher entstanden ist', async () => {
    await seed({ rows: 1 });
    await cleanUpAfterForcedSignOut(userId, () => true);
    await wipeDevice(userId);
    expect(readLoginNotice()).toBeNull();
  });

  it('App während des Löschens geschlossen: Hinweis bleibt ehrlich, der nächste Start holt es nach', async () => {
    await seed({ rows: 1 });
    setLoginNotice('deleted');
    markForWipe(userId);
    expect(readLoginNotice()).toBe('deleted_wiping');
    await finishPendingWipes(() => userId); // gerade angemeldet: nicht anfassen
    expect(await exists()).toBe(true);
    await finishPendingWipes(() => null);
    expect(await exists()).toBe(false);
    expect(readLoginNotice()).toBe('deleted');
  });

  it('„Konto gelöscht“ hat Vorrang und verschwindet mit der nächsten Anmeldung', () => {
    setLoginNotice('deleted');
    expect(readLoginNotice()).toBe('deleted');
    clearAfterSignIn(userId);
    expect(readLoginNotice()).toBeNull();
  });
});
