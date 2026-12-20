import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { rememberItem, renameItem } from '@/shared/catalog/repository';
import { catalogTables, type ItemRow } from '@/shared/catalog/tables';
import { HomebaseDB } from '@/shared/db/database';
import { foundationTables } from '@/shared/household/tables';
import { fitSize } from './resizeImage';
import { TransportError, type SyncRunResult } from '@/shared/sync/types';
import { combineResults, createFileSync, DOWNLOAD_RETRY_MS } from './fileSync';
import { applyImageDraft, FILE_DELETE_DELAY_MS, newFilePath, pendingUploads, undoImageChange } from './store';
import type { FileTransport, PreparedImage } from './types';

const USER = '11111111-1111-4111-8111-111111111111';
const HOUSEHOLD = '22222222-2222-4222-8222-222222222222';
const ctx = { userId: USER, householdId: HOUSEHOLD };

let counter = 0;
const openDbs: HomebaseDB[] = [];
function openDb() {
  // wie im echten Betrieb: Fundament-Tabellen dabei und das Konto bekannt (Gast-Sperre in putRow, Phase 7b)
  const db = new HomebaseDB(`files-test-${++counter}`, [...foundationTables, ...catalogTables]);
  db.userId = USER;
  openDbs.push(db);
  return db;
}
afterEach(async () => {
  for (const db of openDbs.splice(0)) {
    db.close();
    await db.delete();
  }
});

const image = (byte: number): PreparedImage => ({ data: new Uint8Array([byte, byte, byte]).buffer, type: 'image/webp', ext: 'webp' });

/** Datei-Speicher im Arbeitsspeicher; `fail` lässt den nächsten Aufruf scheitern */
class FakeStorage implements FileTransport {
  files = new Map<string, { data: ArrayBuffer; type: string }>();
  calls: string[] = [];
  fail: TransportError | null = null;

  private check(call: string) {
    this.calls.push(call);
    if (this.fail) {
      const error = this.fail;
      this.fail = null;
      throw error;
    }
  }
  async upload(path: string, data: ArrayBuffer, type: string) {
    this.check(`upload ${path}`);
    if (!this.files.has(path)) this.files.set(path, { data, type });
  }
  async download(path: string) {
    this.check(`download ${path}`);
    const file = this.files.get(path);
    if (!file) throw new TransportError('permanent', 'Object not found', { status: 400 });
    return file;
  }
  async remove(path: string) {
    this.check(`remove ${path}`);
    this.files.delete(path);
  }
}

function setup(start = Date.UTC(2026, 11, 15, 12, 0)) {
  const db = openDb();
  const storage = new FakeStorage();
  let clock = start;
  let online = true;
  /** Pfade, auf die auf dem Server noch eine Zeile zeigt (z. B. von einem anderen Gerät hochgeladen) */
  const serverRefs = new Set<string>();
  const rawSync = createFileSync({
    db,
    transport: storage,
    imageTables: ['items', 'categories'],
    now: () => clock,
    isOnline: () => online,
    referencedOnServer: async (path) => serverRefs.has(path),
  });
  // wie im echten Lauf: die Datenzeilen sind vor dem Löschen schon übertragen (Outbox leer)
  const sync = {
    run: async () => {
      await db._outbox.clear();
      return rawSync.run();
    },
    ensureLocal: rawSync.ensureLocal,
  };
  return {
    db,
    storage,
    sync,
    rawSync,
    advance: (ms: number) => (clock += ms),
    setOnline: (value: boolean) => (online = value),
    serverRefs,
    date: () => new Date(clock),
  };
}

async function milk(db: HomebaseDB, now: Date) {
  return rememberItem(db, ctx, { name: 'Milch' }, now);
}

describe('Bildpfad', () => {
  it('folgt dem Muster aus Migration 0007', () => {
    const path = newFilePath(HOUSEHOLD, 'einkauf', 'webp');
    expect(path).toMatch(
      /^22222222-2222-4222-8222-222222222222\/einkauf\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.webp$/,
    );
    expect(newFilePath(HOUSEHOLD, 'einkauf', 'webp')).not.toBe(path);
  });

  it('verkleinert auf höchstens 800 px und vergrößert nie', () => {
    expect(fitSize(4000, 3000)).toEqual({ width: 800, height: 600 });
    expect(fitSize(1000, 2000)).toEqual({ width: 400, height: 800 });
    expect(fitSize(300, 200)).toEqual({ width: 300, height: 200 });
  });
});

describe('Bild setzen und hochladen', () => {
  it('legt das Bild lokal ab, setzt den Pfad und lädt es beim nächsten Lauf hoch', async () => {
    const { db, storage, sync, date } = setup();
    const item = await milk(db, date());
    const change = await applyImageDraft(db, { table: 'items', id: item.id, householdId: HOUSEHOLD, folder: 'einkauf' }, {
      kind: 'new',
      image: image(1),
    });
    expect(change?.previous).toBeNull();
    const path = change!.current!;
    expect(((await db.rows('items').get(item.id)) as ItemRow).image_path).toBe(path);
    expect(await pendingUploads(db)).toBe(1);
    // die Zeile wartet ebenfalls auf den Upload (Outbox)
    expect(await db._outbox.get(['items', item.id])).toBeTruthy();

    const result = await sync.run();
    expect(result).toMatchObject({ ok: true, uploaded: 1 });
    expect(storage.files.has(path)).toBe(true);
    expect(await pendingUploads(db)).toBe(0);
    // lokale Kopie bleibt zum Anzeigen erhalten
    expect((await db._files.get(path))?.upload).toBe(0);
  });

  it('als Gast wird weder Bild noch Zeile gespeichert (Phase 7b)', async () => {
    const { db, date } = setup();
    const item = await milk(db, date());
    await db._outbox.clear();
    await db.rows('household_members').put({
      id: '99999999-9999-4999-8999-999999999999',
      household_id: HOUSEHOLD,
      user_id: USER,
      role: 'guest',
      created_by: USER,
      created_at: date().toISOString(),
      updated_at: date().toISOString(),
      deleted_at: null,
      server_updated_at: date().toISOString(),
    });
    await expect(
      applyImageDraft(db, { table: 'items', id: item.id, householdId: HOUSEHOLD, folder: 'einkauf' }, { kind: 'new', image: image(1) }),
    ).rejects.toThrow('guest.readOnly');
    expect(((await db.rows('items').get(item.id)) as ItemRow).image_path ?? null).toBeNull();
    expect(await pendingUploads(db)).toBe(0);
    expect(await db._outbox.count()).toBe(0);
  });

  it('offline: nichts geht verloren, der nächste Lauf lädt hoch', async () => {
    const { db, storage, sync, date } = setup();
    const item = await milk(db, date());
    const change = await applyImageDraft(db, { table: 'items', id: item.id, householdId: HOUSEHOLD, folder: 'einkauf' }, {
      kind: 'new',
      image: image(2),
    });
    storage.fail = new TransportError('offline', 'Failed to fetch');
    expect(await sync.run()).toMatchObject({ ok: false, errorKind: 'offline', uploaded: 0 });
    expect(await pendingUploads(db)).toBe(1);
    // offline zählt nicht als Fehlversuch (kein Warten)
    expect((await db._files.get(change!.current!))?.attempts).toBe(0);

    expect(await sync.run()).toMatchObject({ ok: true, uploaded: 1 });
    expect(await pendingUploads(db)).toBe(0);
  });

  it('Serverfehler: wartet (backoff) und versucht es später erneut', async () => {
    const { db, storage, sync, advance, date } = setup();
    const item = await milk(db, date());
    await applyImageDraft(db, { table: 'items', id: item.id, householdId: HOUSEHOLD, folder: 'einkauf' }, {
      kind: 'new',
      image: image(3),
    });
    storage.fail = new TransportError('transient', 'Service Unavailable', { status: 503 });
    expect(await sync.run()).toMatchObject({ ok: false, errorKind: 'transient' });
    // gleich danach: Wartezeit läuft noch → kein neuer Versuch
    const callsBefore = storage.calls.length;
    await sync.run();
    expect(storage.calls.length).toBe(callsBefore);
    advance(10_000);
    expect(await sync.run()).toMatchObject({ ok: true, uploaded: 1 });
  });

  it('doppeltes Hochladen (Antwort ging verloren) schadet nicht', async () => {
    const { db, storage, sync, date } = setup();
    const item = await milk(db, date());
    const change = await applyImageDraft(db, { table: 'items', id: item.id, householdId: HOUSEHOLD, folder: 'einkauf' }, {
      kind: 'new',
      image: image(4),
    });
    await sync.run();
    // so tun, als wäre die Bestätigung nie angekommen
    await db._files.update(change!.current!, { upload: 1 });
    expect(await sync.run()).toMatchObject({ ok: true, uploaded: 1 });
    expect(storage.files.size).toBe(1);
  });

  it('„Behalten“ und „Entfernen“ ohne Bild ändern nichts', async () => {
    const { db, date } = setup();
    const item = await milk(db, date());
    const target = { table: 'items', id: item.id, householdId: HOUSEHOLD, folder: 'einkauf' as const };
    expect(await applyImageDraft(db, target, { kind: 'keep' })).toBeNull();
    expect(await applyImageDraft(db, target, { kind: 'remove' })).toBeNull();
    expect(await applyImageDraft(db, target, undefined)).toBeNull();
  });
});

describe('Bild ersetzen, entfernen, Rückgängig', () => {
  async function withUploadedImage() {
    const env = setup();
    const item = await milk(env.db, env.date());
    const first = await applyImageDraft(
      env.db,
      { table: 'items', id: item.id, householdId: HOUSEHOLD, folder: 'einkauf' },
      { kind: 'new', image: image(5) },
    );
    await env.sync.run();
    return { ...env, item, oldPath: first!.current! };
  }

  it('ersetztes Bild wird erst nach der Wartezeit gelöscht (Server und Gerät)', async () => {
    const { db, storage, sync, advance, item, oldPath, date } = await withUploadedImage();
    advance(1000);
    const change = await applyImageDraft(
      db,
      { table: 'items', id: item.id, householdId: HOUSEHOLD, folder: 'einkauf' },
      { kind: 'new', image: image(6) },
      date(),
    );
    expect(change?.previous).toBe(oldPath);
    await sync.run();
    expect(storage.files.has(oldPath)).toBe(true); // Wartezeit läuft noch
    advance(FILE_DELETE_DELAY_MS);
    expect(await sync.run()).toMatchObject({ ok: true, removed: 1 });
    expect(storage.files.has(oldPath)).toBe(false);
    expect(await db._files.get(oldPath)).toBeUndefined();
    expect(storage.files.has(change!.current!)).toBe(true);
  });

  it('Rückgängig holt das alte Bild zurück und wirft das neue weg', async () => {
    const { db, storage, sync, advance, item, oldPath, date } = await withUploadedImage();
    advance(1000);
    const change = await applyImageDraft(
      db,
      { table: 'items', id: item.id, householdId: HOUSEHOLD, folder: 'einkauf' },
      { kind: 'new', image: image(7) },
      date(),
    );
    advance(1000);
    await undoImageChange(db, change!, date());
    expect(((await db.rows('items').get(item.id)) as ItemRow).image_path).toBe(oldPath);

    advance(FILE_DELETE_DELAY_MS);
    await sync.run();
    expect(storage.files.has(oldPath)).toBe(true);
    // das neue Bild war noch nicht hochgeladen → nie auf dem Server, lokal weggeräumt
    expect(storage.files.has(change!.current!)).toBe(false);
    expect(storage.calls).not.toContain(`upload ${change!.current!}`);
    expect(await db._files.get(change!.current!)).toBeUndefined();
    expect(await pendingUploads(db)).toBe(0);
  });

  it('Entfernen setzt den Pfad auf leer; Rückgängig nach Ablauf der Toast-Zeit klappt trotzdem', async () => {
    const { db, storage, sync, advance, item, oldPath, date } = await withUploadedImage();
    advance(1000);
    const change = await applyImageDraft(
      db,
      { table: 'items', id: item.id, householdId: HOUSEHOLD, folder: 'einkauf' },
      { kind: 'remove' },
      date(),
    );
    expect(change).toMatchObject({ previous: oldPath, current: null });
    expect(((await db.rows('items').get(item.id)) as ItemRow).image_path).toBeNull();
    advance(6000); // Toast-Zeit (UNDO_MS) vorbei, Löschung noch nicht fällig
    await sync.run();
    await undoImageChange(db, change!, date());
    advance(FILE_DELETE_DELAY_MS);
    await sync.run();
    expect(storage.files.has(oldPath)).toBe(true);
    expect(await db._file_deletes.count()).toBe(0);
  });

  it('eine Datei, auf die noch eine Zeile zeigt, wird nicht gelöscht (z. B. umbenannter Artikel)', async () => {
    const { db, storage, sync, advance, item, oldPath, date } = await withUploadedImage();
    advance(1000);
    // Umbenennen = Umzug: der neue Artikel erbt das Foto, der alte (gelöscht) zeigt auch noch darauf
    const moved = await renameItem(db, ctx, item.id, 'Hafermilch', date());
    expect(moved.status).toBe('moved');
    expect(moved.item.image_path).toBe(oldPath);
    advance(1000);
    await applyImageDraft(
      db,
      { table: 'items', id: moved.item.id, householdId: HOUSEHOLD, folder: 'einkauf' },
      { kind: 'remove' },
      date(),
    );
    advance(FILE_DELETE_DELAY_MS);
    await sync.run();
    expect(storage.files.has(oldPath)).toBe(true);
    expect(await db._file_deletes.count()).toBe(0);
  });
});

describe('Schutz vor kaputten Bildverweisen', () => {
  it('löscht nicht, wenn auf dem Server noch eine Zeile auf das Bild zeigt (Offline-Gerät hat es zurückgebracht)', async () => {
    const { db, storage, sync, advance, date, serverRefs } = setup();
    const item = await milk(db, date());
    const target = { table: 'items', id: item.id, householdId: HOUSEHOLD, folder: 'einkauf' as const };
    const first = await applyImageDraft(db, target, { kind: 'new', image: image(10) }, date());
    await sync.run();
    advance(1000);
    await applyImageDraft(db, target, { kind: 'new', image: image(11) }, date());
    // ein anderes Gerät lädt seine ältere Fassung hoch, die noch auf das alte Bild zeigt
    serverRefs.add(first!.current!);
    advance(FILE_DELETE_DELAY_MS);
    expect(await sync.run()).toMatchObject({ ok: true, removed: 0 });
    expect(storage.files.has(first!.current!)).toBe(true);
    expect(await db._file_deletes.count()).toBe(0);
  });

  it('Rückgängig nach erledigter Löschung ändert nichts und meldet das', async () => {
    const { db, sync, advance, date } = setup();
    const item = await milk(db, date());
    const target = { table: 'items', id: item.id, householdId: HOUSEHOLD, folder: 'einkauf' as const };
    await applyImageDraft(db, target, { kind: 'new', image: image(12) }, date());
    await sync.run();
    advance(1000);
    const change = await applyImageDraft(db, target, { kind: 'new', image: image(13) }, date());
    advance(FILE_DELETE_DELAY_MS);
    await sync.run(); // altes Bild ist jetzt gelöscht
    await expect(undoImageChange(db, change!, date())).rejects.toMatchObject({ textKey: 'files.undoTooLate' });
    expect(((await db.rows('items').get(item.id)) as ItemRow).image_path).toBe(change!.current);
    expect(await db._file_deletes.count()).toBe(0);
  });

  it('löscht erst, wenn die Bild-Zeilen dieses Geräts übertragen sind', async () => {
    const { db, storage, sync, rawSync, advance, date } = setup();
    const item = await milk(db, date());
    const target = { table: 'items', id: item.id, householdId: HOUSEHOLD, folder: 'einkauf' as const };
    const first = await applyImageDraft(db, target, { kind: 'new', image: image(14) }, date());
    await sync.run();
    advance(1000);
    await applyImageDraft(db, target, { kind: 'new', image: image(15) }, date());
    advance(FILE_DELETE_DELAY_MS);
    // Zeile wartet noch auf das Hochladen → nicht löschen, Vormerkung bleibt
    expect(await rawSync.run({ uploads: false })).toMatchObject({ removed: 0 });
    expect(storage.files.has(first!.current!)).toBe(true);
    expect(await db._file_deletes.count()).toBe(1);
    // nach dem Übertragen der Zeile wird gelöscht
    expect(await sync.run()).toMatchObject({ removed: 1 });
    expect(storage.files.has(first!.current!)).toBe(false);
  });

  it('Löschfrist ist lang genug für Offline-Geräte (7 Tage)', () => {
    expect(FILE_DELETE_DELAY_MS).toBe(7 * 24 * 60 * 60 * 1000);
  });
});

describe('Bild laden (anderes Gerät)', () => {
  it('lädt fehlende Bilder herunter und behält sie', async () => {
    const { db, storage, sync } = setup();
    storage.files.set(`${HOUSEHOLD}/einkauf/x.webp`, { data: image(8).data, type: 'image/webp' });
    await sync.ensureLocal(`${HOUSEHOLD}/einkauf/x.webp`);
    const local = await db._files.get(`${HOUSEHOLD}/einkauf/x.webp`);
    expect(local).toMatchObject({ upload: 0, type: 'image/webp' });
    expect(new Uint8Array(local!.data)).toEqual(new Uint8Array([8, 8, 8]));
    // zweiter Aufruf fragt nicht erneut beim Server
    await sync.ensureLocal(`${HOUSEHOLD}/einkauf/x.webp`);
    expect(storage.calls.filter((c) => c.startsWith('download')).length).toBe(1);
  });

  it('fehlt das Bild noch (Zeile kam vor der Datei), wird es erst nach einer Pause erneut versucht', async () => {
    const { db, storage, sync, advance } = setup();
    const path = `${HOUSEHOLD}/einkauf/y.webp`;
    await sync.ensureLocal(path);
    await sync.ensureLocal(path);
    expect(storage.calls.length).toBe(1);
    storage.files.set(path, { data: image(9).data, type: 'image/webp' });
    advance(DOWNLOAD_RETRY_MS + 1);
    await sync.ensureLocal(path);
    expect(await db._files.get(path)).toBeTruthy();
  });

  it('offline: kein Versuch', async () => {
    const { storage, sync, setOnline } = setup();
    setOnline(false);
    await sync.ensureLocal(`${HOUSEHOLD}/einkauf/z.webp`);
    expect(storage.calls).toEqual([]);
  });
});

describe('Zusammenfassung von Daten- und Dateiabgleich', () => {
  const rowsOk: SyncRunResult = { ok: true, uploaded: 1, downloaded: 0, conflicts: 0 };
  it('Dateifehler machen den Lauf unvollständig, der schwerere Fehler zählt', () => {
    expect(combineResults(rowsOk, { ok: true, uploaded: 0, removed: 0 })).toBe(rowsOk);
    expect(combineResults(rowsOk, { ok: false, uploaded: 0, removed: 0, errorKind: 'offline' })).toMatchObject({
      ok: false,
      errorKind: 'offline',
    });
    expect(
      combineResults(
        { ...rowsOk, ok: false, errorKind: 'auth' },
        { ok: false, uploaded: 0, removed: 0, errorKind: 'transient' },
      ),
    ).toMatchObject({ errorKind: 'auth' });
  });
});
