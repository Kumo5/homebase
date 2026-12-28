import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { HomebaseDB } from '@/shared/db/database';
import { createRow, putRow, softDeleteRow, updateRow } from '@/shared/db/repository';
import { ensurePersonalHousehold } from '@/shared/household/bootstrap';
import { personalHouseholdId, personalMembershipId } from '@/shared/household/ids';
import { foundationTables, isUploadableHousehold, isUploadableMembership } from '@/shared/household/tables';
import { checkUploadOrder, createSyncEngine, toUploadPayload, type SyncEngine } from './engine';
import { FakeServer } from './testing/fakeServer';
import { TransportError, type SyncRow, type SyncTableConfig, type SyncTransport } from './types';

/**
 * Sync-Tests (docs/SYNC.md, Abschnitt 10): zwei „Geräte“ (je eine eigene lokale Datenbank) gegen einen
 * nachgebauten Server mit denselben Regeln wie der Datenbank-Trigger.
 */

const USER = '11111111-1111-4111-8111-111111111111';
const HOUSEHOLD = '22222222-2222-4222-8222-222222222222';

const itemsTable: SyncTableConfig = {
  name: 'items',
  scope: 'household',
  indexes: ['household_id'],
  schema: z.looseObject({
    id: z.uuid(),
    household_id: z.uuid(),
    name: z.string(),
    updated_at: z.string(),
    deleted_at: z.string().nullable(),
    server_updated_at: z.string(),
  }) as z.ZodType<SyncRow>,
};

const IMMUTABLE = {
  items: ['household_id', 'created_by', 'created_at'],
  households: ['created_by', 'created_at'],
  household_members: ['household_id', 'user_id', 'created_by', 'created_at'],
  profiles: ['created_at'],
};

let counter = 0;
const openDbs: HomebaseDB[] = [];

type Device = { db: HomebaseDB; engine: SyncEngine; transport: SyncTransport };

function device(
  server: FakeServer,
  options: {
    tables?: SyncTableConfig[];
    transport?: SyncTransport;
    pageSize?: number;
    householdId?: () => string | null;
  } = {},
): Device {
  const tables = options.tables ?? [itemsTable];
  const db = new HomebaseDB(`test-${++counter}`, tables);
  openDbs.push(db);
  const transport = options.transport ?? server.transportFor(USER);
  const engine = createSyncEngine({
    db,
    transport,
    tables,
    getHouseholdIds: () => {
      const id = (options.householdId ?? (() => HOUSEHOLD))();
      return id ? [id] : [];
    },
    downloadPageSize: options.pageSize ?? 500,
  });
  return { db, engine, transport };
}

const ctx = { userId: USER, householdId: HOUSEHOLD };
const at = (iso: string) => new Date(iso);

afterEach(async () => {
  for (const db of openDbs.splice(0)) {
    db.close();
    await db.delete();
  }
});

describe('Sync-Engine', () => {
  it('offline anlegen, dann online: Zeile ist auf dem Server, Outbox leer', async () => {
    const server = new FakeServer(IMMUTABLE);
    const a = device(server);
    server.offline = true;
    const row = await createRow(a.db, 'items', { name: 'Milch' }, ctx);

    const offlineRun = await a.engine.sync();
    expect(offlineRun.errorKind).toBe('offline');
    expect(await a.db._outbox.count()).toBe(1);
    expect((await a.db._outbox.toArray())[0]!.attempts).toBe(0); // offline zählt nicht als Fehlversuch

    server.offline = false;
    const run = await a.engine.sync();
    expect(run.ok).toBe(true);
    expect(server.table('items').get(row.id)?.name).toBe('Milch');
    expect(server.table('items').get(row.id)?.created_by).toBe(USER);
    expect(await a.db._outbox.count()).toBe(0);
  });

  it('lädt created_by und server_updated_at nie hoch', () => {
    const payload = toUploadPayload({ id: 'x', updated_at: 'y', created_by: 'z', server_updated_at: 'w', name: 'n' });
    expect(payload).toEqual({ id: 'x', updated_at: 'y', name: 'n' });
  });

  it('Konflikt zwischen zwei Geräten: neuere Änderung gewinnt überall, Konflikt ist protokolliert', async () => {
    const server = new FakeServer(IMMUTABLE);
    const a = device(server);
    const b = device(server);
    const row = await createRow(a.db, 'items', { name: 'Brot' }, ctx, at('2026-03-01T10:00:00Z'));
    await a.engine.sync();
    await b.engine.sync();

    // B ändert früher (offline), A ändert später und lädt zuerst hoch
    await updateRow(b.db, 'items', row.id, { name: 'Brot (B)' }, at('2026-03-01T11:00:00Z'));
    await updateRow(a.db, 'items', row.id, { name: 'Brot (A)' }, at('2026-03-01T12:00:00Z'));
    await a.engine.sync();
    const runB = await b.engine.sync();

    expect(runB.conflicts).toBeGreaterThanOrEqual(1);
    expect(server.table('items').get(row.id)?.name).toBe('Brot (A)');
    expect((await b.db.rows('items').get(row.id))?.name).toBe('Brot (A)');
    const conflicts = await b.db._conflicts.toArray();
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0]).toMatchObject({ table: 'items', row_id: row.id, detected: 'upload' });
    expect(conflicts[0]!.lost.name).toBe('Brot (B)');
    expect(await b.db._outbox.count()).toBe(0);
  });

  it('Fehler beim Nachladen nach verlorenem Konflikt: kein zweites Hochladen, kein doppelter Konflikt', async () => {
    const server = new FakeServer(IMMUTABLE);
    const a = device(server);
    const base = server.transportFor(USER);
    const failingFetchRows: SyncTransport = {
      ...base,
      fetchRows: async () => {
        throw new TransportError('permanent', 'Nachladen kaputt');
      },
    };
    const b = device(server, { transport: failingFetchRows });
    const r1 = await createRow(a.db, 'items', { name: 'Brot' }, ctx, at('2026-03-01T10:00:00Z'));
    const r2 = await createRow(a.db, 'items', { name: 'Milch' }, ctx, at('2026-03-01T10:00:00Z'));
    await a.engine.sync();
    await b.engine.sync();

    // B ändert beide Zeilen früher als A → beide Konflikte gehen verloren (zwei Zeilen = ein Paket)
    await updateRow(b.db, 'items', r1.id, { name: 'Brot (B)' }, at('2026-03-01T11:00:00Z'));
    await updateRow(b.db, 'items', r2.id, { name: 'Milch (B)' }, at('2026-03-01T11:00:00Z'));
    await updateRow(a.db, 'items', r1.id, { name: 'Brot (A)' }, at('2026-03-01T12:00:00Z'));
    await updateRow(a.db, 'items', r2.id, { name: 'Milch (A)' }, at('2026-03-01T12:00:00Z'));
    await a.engine.sync();
    await b.engine.sync();

    expect(await b.db._conflicts.count()).toBe(2); // je Zeile genau einmal
    expect(await b.db._outbox.count()).toBe(0); // abgerechnet, nicht erneut senden
    // Der normale Download hat die gewinnende Fassung trotzdem geholt
    expect((await b.db.rows('items').get(r1.id))?.name).toBe('Brot (A)');
    expect((await b.db.rows('items').get(r2.id))?.name).toBe('Milch (A)');
  });

  it('Konflikt beim Download: eigene wartende Änderung ist älter → Server-Fassung, Konflikt protokolliert', async () => {
    const server = new FakeServer(IMMUTABLE);
    const a = device(server);
    const b = device(server);
    const row = await createRow(a.db, 'items', { name: 'Käse' }, ctx, at('2026-03-01T10:00:00Z'));
    await a.engine.sync();
    await b.engine.sync();

    await updateRow(b.db, 'items', row.id, { name: 'Käse (B)' }, at('2026-03-01T11:00:00Z'));
    // B's Upload wartet gerade (z. B. nach einem Fehler), deshalb wird zuerst heruntergeladen
    await b.db._outbox.update(['items', row.id], { next_attempt_at: Date.now() + 60_000 });
    await updateRow(a.db, 'items', row.id, { name: 'Käse (A)' }, at('2026-03-01T12:00:00Z'));
    await a.engine.sync();

    const runB = await b.engine.sync();
    expect(runB.conflicts).toBe(1);
    expect((await b.db.rows('items').get(row.id))?.name).toBe('Käse (A)');
    expect(await b.db._outbox.count()).toBe(0);
    const [conflict] = await b.db._conflicts.toArray();
    expect(conflict).toMatchObject({ detected: 'download', winner_updated_at: '2026-03-01T12:00:00.000+00:00' });
  });

  it('wartende eigene Änderung, die neuer ist, bleibt beim Download erhalten', async () => {
    const server = new FakeServer(IMMUTABLE);
    const a = device(server);
    const b = device(server);
    const row = await createRow(a.db, 'items', { name: 'Tee' }, ctx, at('2026-03-01T10:00:00Z'));
    await a.engine.sync();
    await b.engine.sync();
    await updateRow(a.db, 'items', row.id, { name: 'Tee (A)' }, at('2026-03-01T11:00:00Z'));
    await a.engine.sync();
    await updateRow(b.db, 'items', row.id, { name: 'Tee (B)' }, at('2026-03-01T12:00:00Z'));
    await b.db._outbox.update(['items', row.id], { next_attempt_at: Date.now() + 60_000 });

    await b.engine.sync();
    expect((await b.db.rows('items').get(row.id))?.name).toBe('Tee (B)');
    expect(await b.db._outbox.count()).toBe(1);
    await b.engine.sync({ manual: true }); // manuell: Wartezeit egal
    expect(server.table('items').get(row.id)?.name).toBe('Tee (B)');
  });

  it('viele Zeilen mit gleicher Server-Zeit über eine Seitengrenze: keine Zeile fehlt', async () => {
    const server = new FakeServer(IMMUTABLE);
    const a = device(server);
    server.freezeClock = true;
    for (let i = 0; i < 7; i++) await createRow(a.db, 'items', { name: `Artikel ${i}` }, ctx);
    await a.engine.sync();

    const b = device(server, { pageSize: 3 });
    await b.engine.sync();
    expect(await b.db.rows('items').count()).toBe(7);
  });

  it('offline löschen: deleted_at kommt auf dem Server und beim zweiten Gerät an', async () => {
    const server = new FakeServer(IMMUTABLE);
    const a = device(server);
    const b = device(server);
    const row = await createRow(a.db, 'items', { name: 'Eier' }, ctx);
    await a.engine.sync();
    await b.engine.sync();

    server.offline = true;
    await softDeleteRow(a.db, 'items', row.id);
    await a.engine.sync();
    server.offline = false;
    await a.engine.sync();
    await b.engine.sync();

    expect(server.table('items').get(row.id)?.deleted_at).toBeTruthy();
    expect((await b.db.rows('items').get(row.id))?.deleted_at).toBeTruthy();
  });

  it('doppeltes Senden (Antwort ging verloren): keine Duplikate, gleiches Ergebnis', async () => {
    const server = new FakeServer(IMMUTABLE);
    const real = server.transportFor(USER);
    let loseAnswer = true;
    const flaky: SyncTransport = {
      ...real,
      upsert: async (table, rows) => {
        const result = await real.upsert(table, rows);
        if (loseAnswer) {
          loseAnswer = false;
          throw new TypeError('Failed to fetch'); // Server hat gespeichert, Antwort kam nie an
        }
        return result;
      },
    };
    const a = device(server, { transport: flaky });
    const row = await createRow(a.db, 'items', { name: 'Reis' }, ctx);

    await a.engine.sync();
    expect(await a.db._outbox.count()).toBe(1); // noch nicht bestätigt
    await a.engine.sync();
    expect(await a.db._outbox.count()).toBe(0);
    expect(server.table('items').size).toBe(1);
    expect(server.table('items').get(row.id)?.name).toBe('Reis');
    expect(await a.db._conflicts.count()).toBe(0);
  });

  it('Abbruch mitten im Download: nichts geht verloren, der nächste Lauf macht es fertig', async () => {
    const server = new FakeServer(IMMUTABLE);
    const a = device(server);
    for (let i = 0; i < 5; i++) await createRow(a.db, 'items', { name: `Zeile ${i}` }, ctx);
    await a.engine.sync();

    const real = server.transportFor(USER);
    let calls = 0;
    const breaking: SyncTransport = {
      ...real,
      fetchChanges: async (table, opts) => {
        if (++calls === 2) throw new TypeError('Failed to fetch');
        return real.fetchChanges(table, opts);
      },
    };
    const b = device(server, { transport: breaking, pageSize: 2 });
    const first = await b.engine.sync();
    expect(first.ok).toBe(false);
    expect(await b.db.rows('items').count()).toBe(2);
    await b.engine.sync();
    expect(await b.db.rows('items').count()).toBe(5);
  });

  it('Änderung während eines laufenden Uploads: neuere Fassung bleibt in der Outbox und wird nachgeschickt', async () => {
    const server = new FakeServer(IMMUTABLE);
    let a: Device | undefined;
    let rowId = '';
    let changed = false;
    const transport = server.transportFor(USER, {
      beforeUpsert: async () => {
        if (!changed && a) {
          changed = true;
          await updateRow(a.db, 'items', rowId, { name: 'Nudeln (neu)' });
        }
      },
    });
    a = device(server, { transport });
    rowId = (await createRow(a.db, 'items', { name: 'Nudeln' }, ctx, at('2026-03-01T10:00:00Z'))).id;

    await a.engine.sync();
    expect(server.table('items').get(rowId)?.name).toBe('Nudeln');
    expect(await a.db._outbox.count()).toBe(1);
    await a.engine.sync();
    expect(server.table('items').get(rowId)?.name).toBe('Nudeln (neu)');
    expect(await a.db._outbox.count()).toBe(0);
  });

  it('alter Upload nach neuerem: Server behält die neuere Fassung', async () => {
    const server = new FakeServer(IMMUTABLE);
    const t = server.transportFor(USER);
    const base = { id: '33333333-3333-4333-8333-333333333333', household_id: HOUSEHOLD, name: 'neu', deleted_at: null };
    await t.upsert('items', [{ ...base, updated_at: '2026-03-02T00:00:00.000Z' }]);
    const answer = await t.upsert('items', [{ ...base, name: 'alt', updated_at: '2026-03-01T00:00:00.000Z' }]);
    expect(answer).toEqual([]);
    expect(server.table('items').get(base.id)?.name).toBe('neu');
  });

  it('eine abgelehnte Zeile blockiert die anderen nicht und wartet mit wachsender Pause', async () => {
    const server = new FakeServer(IMMUTABLE);
    const a = device(server);
    server.rejectName = 'kaputt';
    const good = await createRow(a.db, 'items', { name: 'gut' }, ctx);
    const bad = await createRow(a.db, 'items', { name: 'kaputt' }, ctx);

    const run = await a.engine.sync();
    expect(run.ok).toBe(false);
    expect(run.errorKind).toBe('permanent');
    expect(server.table('items').has(good.id)).toBe(true);
    const entry = await a.db._outbox.get(['items', bad.id]);
    expect(entry?.attempts).toBe(1);
    expect(entry?.next_attempt_at).toBeGreaterThan(Date.now());
    expect(entry?.error_kind).toBe('permanent');
  });

  it('Erststart: Haushalt, Mitgliedschaft, Profil und erste Daten in einem Lauf, richtige Reihenfolge', async () => {
    const server = new FakeServer(IMMUTABLE);
    const tables = [...foundationTables, itemsTable];
    let householdId: string | null = null;
    const a = device(server, { tables, householdId: () => householdId });

    const current = await ensurePersonalHousehold({ db: a.db, userId: USER, email: 'jo@example.org', pull: () => a.engine.sync() });
    householdId = current.householdId;
    expect(current).toEqual({ householdId: personalHouseholdId(USER), role: 'owner' });
    await createRow(a.db, 'items', { name: 'Erster Eintrag' }, { userId: USER, householdId });

    const run = await a.engine.sync();
    expect(run.ok).toBe(true);
    expect(server.upsertLog).toEqual(['households', 'household_members', 'profiles', 'items']);
    expect(server.table('profiles').get(USER)?.display_name).toBe('jo');
  });

  it('zweites Gerät übernimmt den vorhandenen Haushalt statt einen neuen anzulegen', async () => {
    const server = new FakeServer(IMMUTABLE);
    const tables = [...foundationTables];
    const a = device(server, { tables });
    await ensurePersonalHousehold({ db: a.db, userId: USER, email: null, pull: () => a.engine.sync() });
    await updateRow(a.db, 'households', personalHouseholdId(USER), { name: 'Familie' });
    await a.engine.sync();

    const b = device(server, { tables });
    const uploadsBefore = server.upsertLog.length;
    await ensurePersonalHousehold({ db: b.db, userId: USER, email: null, pull: () => b.engine.sync() });
    expect((await b.db.rows('households').get(personalHouseholdId(USER)))?.name).toBe('Familie');
    expect(await b.db._outbox.count()).toBe(0);
    expect(server.upsertLog.length).toBe(uploadsBefore);
  });

  it('Kind-Tabelle: Fehler, während die Eltern-Tabelle noch wartet, zählt nicht als Fehlversuch', async () => {
    const server = new FakeServer(IMMUTABLE);
    const parent: SyncTableConfig = { ...itemsTable, name: 'lists' };
    const real = server.transportFor(USER);
    const transport: SyncTransport = {
      ...real,
      upsert: async (table, rows) => {
        if (table === 'lists') throw new TransportError('transient', 'Server überlastet', { status: 503 });
        if (table === 'items') throw new TransportError('permanent', 'foreign key violation', { code: '23503', status: 409 });
        return real.upsert(table, rows);
      },
    };
    const a = device(server, { tables: [parent, itemsTable], transport });
    await createRow(a.db, 'lists', { name: 'Liste' }, ctx);
    const item = await createRow(a.db, 'items', { name: 'Eintrag' }, ctx);
    await a.engine.sync();
    expect((await a.db._outbox.get(['items', item.id]))?.attempts).toBe(0);
  });

  it('ein Lauf zur Zeit: gleichzeitige Aufrufe laufen nacheinander, nichts doppelt', async () => {
    const server = new FakeServer(IMMUTABLE);
    const a = device(server);
    await createRow(a.db, 'items', { name: 'A' }, ctx);
    await Promise.all([a.engine.sync(), a.engine.sync(), a.engine.sync()]);
    expect(server.upsertLog).toEqual(['items']);
    expect(await a.db._outbox.count()).toBe(0);
  });
});

describe('Sync-Engine: Zeiten aus der Zukunft (0024)', () => {
  it('Uhr geht Jahre vor: Die gekürzte Zeit gilt auch lokal, andere Geräte bleiben handlungsfähig', async () => {
    const server = new FakeServer(IMMUTABLE);
    const a = device(server);
    const b = device(server);
    const row = await createRow(a.db, 'items', { name: 'Brot' }, ctx, at('2099-01-01T10:00:00Z'));
    await a.engine.sync();
    const local = (await a.db.rows('items').get(row.id))!;
    expect(Date.parse(local.updated_at)).toBeLessThan(Date.now() + 25 * 60 * 60 * 1000);
    expect(await a.db._outbox.count()).toBe(0);

    await b.engine.sync();
    await updateRow(b.db, 'items', row.id, { name: 'Brot (B)' });
    await b.engine.sync();
    await a.engine.sync();
    expect(server.table('items').get(row.id)?.name).toBe('Brot (B)');
    expect((await a.db.rows('items').get(row.id))?.name).toBe('Brot (B)');
  });

  it('Während des Hochladens weitergeschrieben: Die neuere Eingabe bleibt und kommt beim nächsten Lauf an', async () => {
    const server = new FakeServer(IMMUTABLE);
    let edit: (() => Promise<unknown>) | null = null;
    const transport = server.transportFor(USER, { beforeUpsert: async () => void (await edit?.()) });
    const a = device(server, { transport });
    const row = await createRow(a.db, 'items', { name: 'Brot' }, ctx, at('2099-01-01T10:00:00Z'));
    edit = async () => {
      edit = null;
      await updateRow(a.db, 'items', row.id, { name: 'Brot, zwei' }, at('2099-01-01T10:00:05Z'));
    };
    await a.engine.sync();
    await a.engine.sync();
    expect((await a.db.rows('items').get(row.id))?.name).toBe('Brot, zwei');
    expect(server.table('items').get(row.id)?.name).toBe('Brot, zwei');
    expect(await a.db._outbox.count()).toBe(0);
  });

  it('Eine lokale Zeile aus ferner Zukunft ohne wartende Änderung folgt wieder dem Server', async () => {
    const server = new FakeServer(IMMUTABLE);
    const a = device(server);
    const row = await createRow(a.db, 'items', { name: 'Brot' }, ctx);
    await a.engine.sync();
    await a.db.rows('items').update(row.id, { name: 'eingefroren', updated_at: '2099-01-01T00:00:00.000Z' });
    await a.engine.sync();
    expect((await a.db.rows('items').get(row.id))?.name).toBe('Brot');
  });

  it('Eine Zeile mit unlesbarer Zeit wird übersprungen, die übrigen kommen an', async () => {
    const server = new FakeServer(IMMUTABLE);
    const a = device(server);
    const b = device(server);
    const bad = await createRow(a.db, 'items', { name: 'kaputt' }, ctx);
    const good = await createRow(a.db, 'items', { name: 'gut' }, ctx);
    await a.engine.sync();
    server.table('items').get(bad.id)!.checked_at = 'infinity';
    const run = await b.engine.sync();
    expect(run.ok).toBe(true);
    expect(await b.db.rows('items').get(bad.id)).toBeUndefined();
    expect((await b.db.rows('items').get(good.id))?.name).toBe('gut');
  });
});

describe('Sync-Engine: Fremdschlüssel (Eltern vor Kindern)', () => {
  const plain = (name: string, references?: Record<string, string>): SyncTableConfig => ({
    name,
    scope: 'household',
    indexes: ['household_id'],
    references,
    schema: z.looseObject({
      id: z.uuid(),
      household_id: z.uuid(),
      updated_at: z.string(),
      deleted_at: z.string().nullable(),
      server_updated_at: z.string(),
    }) as z.ZodType<SyncRow>,
  });

  // Gleiche Reihenfolge und Verweise wie in supabase/migrations/0004_einkauf.sql
  const shoppingTables = [
    plain('categories'),
    plain('items', { category_id: 'categories' }),
    plain('shopping_lists'),
    plain('shopping_list_entries', { list_id: 'shopping_lists', item_id: 'items', category_id: 'categories' }),
  ];
  const FOREIGN_KEYS = Object.fromEntries(shoppingTables.map((t) => [t.name, t.references ?? {}]));
  const SHOPPING_IMMUTABLE = Object.fromEntries(
    shoppingTables.map((t) => [t.name, ['household_id', 'created_by', 'created_at']]),
  );

  it('offline neue Kategorie, neuer Artikel und Eintrag (in beliebiger Reihenfolge angelegt): alles kommt an', async () => {
    const server = new FakeServer(SHOPPING_IMMUTABLE, FOREIGN_KEYS);
    const a = device(server, { tables: shoppingTables });
    server.offline = true;

    // Absichtlich „falsch herum“ angelegt: erst der Eintrag, dann seine Eltern.
    const categoryId = crypto.randomUUID();
    const itemId = crypto.randomUUID();
    const listId = crypto.randomUUID();
    const entry = await createRow(
      a.db,
      'shopping_list_entries',
      { list_id: listId, item_id: itemId, category_id: categoryId, quantity: 2 },
      ctx,
    );
    await createRow(a.db, 'shopping_lists', { id: listId, name: 'Wocheneinkauf' }, ctx);
    await createRow(a.db, 'items', { id: itemId, name: 'Milch', category_id: categoryId }, ctx);
    await createRow(a.db, 'categories', { id: categoryId, name: 'Milchprodukte' }, ctx);
    expect((await a.engine.sync()).errorKind).toBe('offline');

    server.offline = false;
    const run = await a.engine.sync();
    expect(run.ok).toBe(true);
    expect(server.upsertLog).toEqual(['categories', 'items', 'shopping_lists', 'shopping_list_entries']);
    expect(server.table('shopping_list_entries').get(entry.id)?.item_id).toBe(itemId);
    expect(await a.db._outbox.count()).toBe(0);
  });

  it('Kategorie scheitert vorübergehend: Artikel und Eintrag warten ohne Fehlversuch, nächster Lauf lädt alles', async () => {
    const server = new FakeServer(SHOPPING_IMMUTABLE, FOREIGN_KEYS);
    const real = server.transportFor(USER);
    let categoryFailures = 1;
    const transport: SyncTransport = {
      ...real,
      upsert: async (table, rows) => {
        if (table === 'categories' && categoryFailures-- > 0) {
          throw new TransportError('transient', 'Server überlastet', { status: 503 });
        }
        return real.upsert(table, rows);
      },
    };
    const a = device(server, { tables: shoppingTables, transport });
    const category = await createRow(a.db, 'categories', { name: 'Milchprodukte' }, ctx);
    const item = await createRow(a.db, 'items', { name: 'Milch', category_id: category.id }, ctx);
    const list = await createRow(a.db, 'shopping_lists', { name: 'Wocheneinkauf' }, ctx);
    const entry = await createRow(
      a.db,
      'shopping_list_entries',
      { list_id: list.id, item_id: item.id, category_id: category.id },
      ctx,
    );

    const first = await a.engine.sync();
    expect(first.ok).toBe(false);
    expect((await a.db._outbox.get(['categories', category.id]))?.attempts).toBe(1);
    // Kinder sind am Fremdschlüssel gescheitert, zählt aber nicht als Fehlversuch (Eltern warten noch)
    expect((await a.db._outbox.get(['items', item.id]))?.attempts).toBe(0);
    expect((await a.db._outbox.get(['shopping_list_entries', entry.id]))?.attempts).toBe(0);
    expect(server.table('shopping_lists').has(list.id)).toBe(true);

    const second = await a.engine.sync({ manual: true });
    expect(second.ok).toBe(true);
    expect(server.table('shopping_list_entries').has(entry.id)).toBe(true);
    expect(await a.db._outbox.count()).toBe(0);
  });

  it('falsche Reihenfolge wird schon beim Start erkannt', () => {
    expect(() => checkUploadOrder(shoppingTables)).not.toThrow();
    const [categories, items, lists, entries] = shoppingTables;
    expect(() => checkUploadOrder([items!, categories!])).toThrow(/items\.category_id.*categories/);
    expect(() => checkUploadOrder([categories!, items!, entries!, lists!])).toThrow(/shopping_lists/);
    expect(() => checkUploadOrder([categories!, categories!])).toThrow(/doppelt/);
  });
});


describe('Sync-Engine: Haushalte und Mitgliedschaften nur über Funktionen (0011)', () => {
  const SHARED = '33333333-3333-4333-8333-333333333333';
  const MEMBERSHIP = '44444444-4444-4444-8444-444444444444';
  const OTHER_USER = '55555555-5555-4555-8555-555555555555';
  const base = {
    created_by: USER,
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
    deleted_at: null,
    server_updated_at: '2026-01-01T00:00:00.000000+00:00',
  };

  /** Server mit einem weiteren (gemeinsamen) Haushalt, in dem USER Eigentümer ist; Gerät hat ihn schon geladen. */
  async function setup() {
    const server = new FakeServer(IMMUTABLE);
    const a = device(server, { tables: [...foundationTables] });
    await ensurePersonalHousehold({ db: a.db, userId: USER, email: null, pull: () => a.engine.sync() });
    await a.engine.sync();
    server.table('households').set(SHARED, { id: SHARED, name: 'Familie', ...base });
    server.table('household_members').set(MEMBERSHIP, {
      id: MEMBERSHIP,
      household_id: SHARED,
      user_id: USER,
      role: 'owner',
      ...base,
    });
    await a.engine.sync();
    expect(await a.db.rows('households').get(SHARED)).toBeTruthy();
    expect(await a.db._outbox.count()).toBe(0);
    return { server, a };
  }

  it('lokale Änderung an einem weiteren Haushalt wird nie hochgeladen, Server-Fassung kommt zurück', async () => {
    const { server, a } = await setup();
    const uploadsBefore = server.upsertLog.length;
    await updateRow(a.db, 'households', SHARED, { name: 'Umbenannt' });
    await softDeleteRow(a.db, 'households', SHARED);

    const run = await a.engine.sync();
    expect(run.ok).toBe(true);
    expect(server.upsertLog.slice(uploadsBefore)).not.toContain('households');
    expect(await a.db._outbox.count()).toBe(0);
    const local = await a.db.rows('households').get(SHARED);
    expect(local?.name).toBe('Familie');
    expect(local?.deleted_at).toBeNull();
    expect(server.table('households').get(SHARED)?.name).toBe('Familie');
    expect(await a.db._conflicts.where('at').above('').count()).toBeGreaterThan(0);
  });

  it('lokale Änderung an einer Mitgliedschaft (Rolle) wird nie hochgeladen, Server-Fassung kommt zurück', async () => {
    const { server, a } = await setup();
    const uploadsBefore = server.upsertLog.length;
    await updateRow(a.db, 'household_members', MEMBERSHIP, { role: 'guest' });

    const run = await a.engine.sync();
    expect(run.ok).toBe(true);
    expect(server.upsertLog.slice(uploadsBefore)).not.toContain('household_members');
    expect(await a.db._outbox.count()).toBe(0);
    expect((await a.db.rows('household_members').get(MEMBERSHIP))?.role).toBe('owner');
  });

  it('lokal erfundene Mitgliedschaft (anderer Nutzer) wird nie gesendet und hängt nicht in der Warteschlange', async () => {
    const { server, a } = await setup();
    const uploadsBefore = server.upsertLog.length;
    await putRow(a.db, 'household_members', {
      id: '66666666-6666-4666-8666-666666666666',
      household_id: SHARED,
      user_id: OTHER_USER,
      role: 'member',
      created_by: USER,
      created_at: base.created_at,
      updated_at: '2026-02-01T00:00:00.000Z',
      deleted_at: null,
    });

    const run = await a.engine.sync();
    expect(run.ok).toBe(true);
    expect(server.upsertLog.slice(uploadsBefore)).toEqual([]);
    expect(await a.db._outbox.count()).toBe(0);
    expect(server.table('household_members').has('66666666-6666-4666-8666-666666666666')).toBe(false);
  });

  it('offline: gesperrte Zeile bleibt vorgemerkt, ohne Fehlversuch; online wird sie aufgeräumt', async () => {
    const { server, a } = await setup();
    await updateRow(a.db, 'households', SHARED, { name: 'Offline umbenannt' });
    server.offline = true;
    const offline = await a.engine.sync();
    expect(offline.ok).toBe(false);
    const entry = await a.db._outbox.get(['households', SHARED]);
    expect(entry?.attempts).toBe(0);

    server.offline = false;
    const online = await a.engine.sync();
    expect(online.ok).toBe(true);
    expect(await a.db._outbox.count()).toBe(0);
    expect((await a.db.rows('households').get(SHARED))?.name).toBe('Familie');
  });

  it('persönlicher Haushalt und eigene Eigentümer-Mitgliedschaft gehen weiter über den normalen Upload', async () => {
    const { server, a } = await setup();
    await updateRow(a.db, 'households', personalHouseholdId(USER), { name: 'Zuhause' });
    const run = await a.engine.sync();
    expect(run.ok).toBe(true);
    expect(server.table('households').get(personalHouseholdId(USER))?.name).toBe('Zuhause');
    expect(await a.db._outbox.count()).toBe(0);
  });

  it('Regeln: nur persönliche, nicht gelöschte Zeilen sind hochladbar', () => {
    const personal = { id: personalHouseholdId(USER), created_by: USER, updated_at: base.updated_at, deleted_at: null };
    expect(isUploadableHousehold(personal)).toBe(true);
    expect(isUploadableHousehold({ ...personal, deleted_at: base.updated_at })).toBe(false);
    expect(isUploadableHousehold({ ...personal, id: SHARED })).toBe(false);
    const own = {
      id: personalMembershipId(USER),
      household_id: personalHouseholdId(USER),
      user_id: USER,
      role: 'owner',
      updated_at: base.updated_at,
      deleted_at: null,
    };
    expect(isUploadableMembership(own)).toBe(true);
    expect(isUploadableMembership({ ...own, role: 'guest' })).toBe(false);
    expect(isUploadableMembership({ ...own, household_id: SHARED })).toBe(false);
    expect(isUploadableMembership({ ...own, id: MEMBERSHIP })).toBe(false);
  });
});
