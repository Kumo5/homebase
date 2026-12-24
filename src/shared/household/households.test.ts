import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { HomebaseDB } from '@/shared/db/database';
import { createRow } from '@/shared/db/repository';
import { createSyncEngine } from '@/shared/sync/engine';
import { FakeServer } from '@/shared/sync/testing/fakeServer';
import type { SyncRow, SyncTableConfig } from '@/shared/sync/types';
import { ensurePersonalHousehold } from './bootstrap';
import { activeHouseholdIds, myHouseholds, pickActive } from './households';
import { personalHouseholdId, personalMembershipId } from './ids';
import { purgeLostHouseholds, resetFoundationCursors } from './purge';
import { foundationTables } from './tables';

/**
 * Phase 7a: mehrere Haushalte auf einem Gerät. Nachgebauter Server (ohne RLS: er liefert, was in ihm steht),
 * echte Sync-Engine und lokale Datenbank.
 */

const USER = '11111111-1111-4111-8111-111111111111';
const OTHER = '55555555-5555-4555-8555-555555555555';
const SHARED = '33333333-3333-4333-8333-333333333333';
const MEMBERSHIP = '44444444-4444-4444-8444-444444444444';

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
const tables = [...foundationTables, itemsTable];

const IMMUTABLE = {
  items: ['household_id', 'created_by', 'created_at'],
  households: ['created_by', 'created_at'],
  household_members: ['household_id', 'user_id', 'created_by', 'created_at'],
  profiles: ['created_at'],
};

const base = {
  created_at: '2026-01-01T00:00:00.000Z',
  updated_at: '2026-01-01T00:00:00.000Z',
  deleted_at: null,
  server_updated_at: '2026-01-01T00:00:00.000000+00:00',
};

let counter = 0;
const openDbs: HomebaseDB[] = [];
afterEach(async () => {
  for (const db of openDbs.splice(0)) {
    db.close();
    await db.delete();
  }
});

function device(server: FakeServer) {
  const db = new HomebaseDB(`households-${++counter}`, tables);
  openDbs.push(db);
  const engine = createSyncEngine({
    db,
    transport: server.transportFor(USER),
    tables,
    getHouseholdIds: () => activeHouseholdIds(db, USER),
  });
  return { db, engine };
}

/** Server mit einem gemeinsamen Haushalt (Eigentümer OTHER), in dem USER Mitglied ist, samt einem Artikel. */
function serverWithSharedHousehold(): FakeServer {
  const server = new FakeServer(IMMUTABLE);
  server.table('households').set(SHARED, { id: SHARED, name: 'Familie', created_by: OTHER, ...base });
  server.table('household_members').set(MEMBERSHIP, {
    id: MEMBERSHIP,
    household_id: SHARED,
    user_id: USER,
    role: 'member',
    created_by: OTHER,
    ...base,
  });
  server.table('items').set('77777777-7777-4777-8777-777777777777', {
    id: '77777777-7777-4777-8777-777777777777',
    household_id: SHARED,
    name: 'Familienmilch',
    created_by: OTHER,
    ...base,
  });
  return server;
}

describe('Persönlicher Haushalt beim Erststart (Phase 7a)', () => {
  it('Eingeladene mit nur einer Mitgliedschaft in einem gemeinsamen Haushalt bekommen trotzdem ihren persönlichen', async () => {
    const server = serverWithSharedHousehold();
    const a = device(server);

    const current = await ensurePersonalHousehold({ db: a.db, userId: USER, email: 'jo@example.org', pull: () => a.engine.sync() });
    expect(current).toEqual({ householdId: personalHouseholdId(USER), role: 'owner' });
    expect(await a.db.rows('household_members').get(personalMembershipId(USER))).toBeTruthy();

    const run = await a.engine.sync();
    expect(run.ok).toBe(true);
    expect(server.table('households').has(personalHouseholdId(USER))).toBe(true);
    expect(server.table('household_members').has(personalMembershipId(USER))).toBe(true);
    expect(server.table('profiles').has(USER)).toBe(true);

    const list = await myHouseholds(a.db, USER);
    expect(list.map((h) => [h.name, h.personal])).toEqual([
      ['Mein Haushalt', true],
      ['Familie', false],
    ]);
  });

  it('vorhandener persönlicher Haushalt wird nicht neu angelegt, auch wenn es weitere gibt', async () => {
    const server = serverWithSharedHousehold();
    const first = device(server);
    await ensurePersonalHousehold({ db: first.db, userId: USER, email: null, pull: () => first.engine.sync() });
    await first.engine.sync();

    const second = device(server);
    const uploadsBefore = server.upsertLog.length;
    await ensurePersonalHousehold({ db: second.db, userId: USER, email: null, pull: () => second.engine.sync() });
    expect(await second.db._outbox.count()).toBe(0);
    expect(server.upsertLog.length).toBe(uploadsBefore);
  });

  it('offline und ohne irgendeine Mitgliedschaft: persönlicher Haushalt entsteht lokal', async () => {
    const server = new FakeServer(IMMUTABLE);
    server.offline = true;
    const a = device(server);
    const current = await ensurePersonalHousehold({ db: a.db, userId: USER, email: null, pull: () => a.engine.sync() });
    expect(current.householdId).toBe(personalHouseholdId(USER));
    expect(await a.db._outbox.count()).toBe(3);
  });
});

describe('Mehrere Haushalte: Download und Aufräumen (Phase 7a)', () => {
  it('lädt die Daten aller Haushalte, mit eigenem Stand je Haushalt', async () => {
    const server = serverWithSharedHousehold();
    const a = device(server);
    await ensurePersonalHousehold({ db: a.db, userId: USER, email: null, pull: () => a.engine.sync() });
    await createRow(a.db, 'items', { name: 'Eigene Milch' }, { userId: USER, householdId: personalHouseholdId(USER) });
    await a.engine.sync();

    const names = (await a.db.rows('items').toArray()).map((r) => r.name).sort();
    expect(names).toEqual(['Eigene Milch', 'Familienmilch']);
    const keys = (await a.db._sync_state.toArray()).map((s) => s.table);
    expect(keys).toContain(`items@${SHARED}`);
    expect(keys).toContain(`items@${personalHouseholdId(USER)}`);
  });

  it('neuer Haushalt nach dem ersten Lauf: ältere Daten kommen trotzdem vollständig an', async () => {
    const server = new FakeServer(IMMUTABLE);
    const a = device(server);
    await ensurePersonalHousehold({ db: a.db, userId: USER, email: null, pull: () => a.engine.sync() });
    await a.engine.sync();

    // später beigetreten: Haushalt und Artikel sind älter als der Stand des Geräts
    const later = serverWithSharedHousehold();
    for (const name of ['households', 'household_members', 'items']) {
      for (const [id, row] of later.table(name)) {
        server.table(name).set(id, { ...row, server_updated_at: '2030-01-01T00:00:00.000000+00:00' });
      }
    }
    server.table('items').set('88888888-8888-4888-8888-888888888888', {
      id: '88888888-8888-4888-8888-888888888888',
      household_id: SHARED,
      name: 'Alter Eintrag',
      created_by: OTHER,
      ...base,
    });
    await a.engine.sync();
    const names = (await a.db.rows('items').toArray()).map((r) => r.name).sort();
    expect(names).toEqual(['Alter Eintrag', 'Familienmilch']);
  });

  it('verlorener Haushalt (entfernt): Daten, Warteschlange, Stand und Bilder verschwinden vom Gerät', async () => {
    const server = serverWithSharedHousehold();
    const a = device(server);
    await ensurePersonalHousehold({ db: a.db, userId: USER, email: null, pull: () => a.engine.sync() });
    await createRow(a.db, 'items', { name: 'Eigene Milch' }, { userId: USER, householdId: personalHouseholdId(USER) });
    await a.engine.sync();
    await a.db._files.put({ path: `${SHARED}/einkauf/bild.webp`, upload: 0 } as never);
    await a.db._files.put({ path: `${personalHouseholdId(USER)}/einkauf/eigen.webp`, upload: 0 } as never);

    // USER wird entfernt, hat aber offline noch etwas im gemeinsamen Haushalt eingetragen
    server.table('household_members').set(MEMBERSHIP, {
      ...server.table('household_members').get(MEMBERSHIP)!,
      deleted_at: '2026-06-01T00:00:00.000Z',
      updated_at: '2026-06-01T00:00:00.000Z',
      server_updated_at: '2031-01-01T00:00:00.000000+00:00',
    });
    await createRow(a.db, 'items', { name: 'Offline eingetragen' }, { userId: USER, householdId: SHARED });
    server.offline = true;
    await a.engine.sync();
    server.offline = false;
    await a.engine.sync();

    expect(await purgeLostHouseholds(a.db, tables, USER)).toEqual([SHARED]);
    const left = await a.db.rows('items').toArray();
    expect(left.map((r) => r.name)).toEqual(['Eigene Milch']);
    expect(await a.db.rows('households').get(SHARED)).toBeUndefined();
    expect((await a.db._outbox.toArray()).filter((e) => e.table === 'items')).toEqual([]);
    expect((await a.db._sync_state.toArray()).some((s) => s.table.endsWith(SHARED))).toBe(false);
    // Stand von Haushalten/Mitgliedschaften zurückgesetzt: ein erneuter Beitritt lädt alles wieder vollständig
    expect(await a.db._sync_state.get('households')).toBeUndefined();
    expect(await a.db._sync_state.get('household_members')).toBeUndefined();
    expect((await a.db._files.toArray()).map((f) => f.path)).toEqual([`${personalHouseholdId(USER)}/einkauf/eigen.webp`]);
    // die eigene beendete Mitgliedschaft bleibt als Merkzeichen, die App wählt den persönlichen Haushalt
    expect((await a.db.rows('household_members').get(MEMBERSHIP))?.deleted_at).toBeTruthy();
    const list = await myHouseholds(a.db, USER);
    expect(pickActive(list, SHARED)?.id).toBe(personalHouseholdId(USER));
    // zweiter Aufruf: nichts mehr zu tun
    expect(await purgeLostHouseholds(a.db, tables, USER)).toEqual([]);
  });

  it('der persönliche Haushalt wird nie aufgeräumt, aktive Haushalte bleiben unberührt', async () => {
    const server = serverWithSharedHousehold();
    const a = device(server);
    await ensurePersonalHousehold({ db: a.db, userId: USER, email: null, pull: () => a.engine.sync() });
    await a.engine.sync();
    // selbst wenn die persönliche Mitgliedschaft lokal fehlen sollte
    await a.db.rows('household_members').delete(personalMembershipId(USER));
    expect(await purgeLostHouseholds(a.db, tables, USER)).toEqual([]);
    expect(await a.db.rows('households').get(personalHouseholdId(USER))).toBeTruthy();
    expect((await a.db.rows('items').toArray()).map((r) => r.name)).toEqual(['Familienmilch']);
  });

  it('nur ohne Nachweis (Mitgliedschaft fehlt bloß, z. B. Download abgebrochen): nichts wird gelöscht', async () => {
    const server = serverWithSharedHousehold();
    const a = device(server);
    await ensurePersonalHousehold({ db: a.db, userId: USER, email: null, pull: () => a.engine.sync() });
    await a.engine.sync();
    // Haushalt und Artikel sind da, die Mitgliedschaft fehlt lokal (wie nach einem halben Download)
    await a.db.rows('household_members').delete(MEMBERSHIP);
    expect(await purgeLostHouseholds(a.db, tables, USER)).toEqual([]);
    expect(await a.db.rows('households').get(SHARED)).toBeTruthy();
    expect((await a.db.rows('items').toArray()).map((r) => r.name)).toEqual(['Familienmilch']);
  });

  it('Aufräumen läuft nur nach einem vollständig erfolgreichen Lauf (in der Sync-Sperre)', async () => {
    const server = serverWithSharedHousehold();
    const db = new HomebaseDB(`households-${++counter}`, tables);
    openDbs.push(db);
    let calls = 0;
    const engine = createSyncEngine({
      db,
      transport: server.transportFor(USER),
      tables,
      getHouseholdIds: () => activeHouseholdIds(db, USER),
      afterSuccess: async () => {
        calls++;
      },
    });
    server.offline = true;
    await engine.sync();
    expect(calls).toBe(0);
    server.offline = false;
    const result = await engine.sync();
    expect(result.ok).toBe(true);
    expect(calls).toBe(1);
  });

  it('Auswahl: gewählter Haushalt, sonst persönlicher', () => {
    const list = [
      { id: 'p', name: 'Mein Haushalt', role: 'owner' as const, personal: true, region: null },
      { id: 'f', name: 'Familie', role: 'member' as const, personal: false, region: null },
    ];
    expect(pickActive(list, 'f')?.id).toBe('f');
    expect(pickActive(list, 'weg')?.id).toBe('p');
    expect(pickActive(list, null)?.id).toBe('p');
    expect(pickActive([], null)).toBeNull();
  });
});

describe('Beitritt mit bestehendem Konto (Phase 7b)', () => {
  it('Haushalt und andere Mitglieder sind älter als der Sync-Stand und kommen erst nach dem Zurücksetzen an', async () => {
    const server = new FakeServer(IMMUTABLE);
    const ts = (d: string) => `${d}T00:00:00.000000+00:00`;
    // Vor dem Beitritt sieht das Konto nur sein Profil (Stand Juni)
    server.table('profiles').set(USER, { id: USER, display_name: 'Ich', default_household_id: null, settings: {}, ...base, server_updated_at: ts('2026-06-01') });
    server.table('households').set('aaaaaaaa-0000-4000-8000-00000000000a', { id: 'aaaaaaaa-0000-4000-8000-00000000000a', name: 'Vorher', created_by: USER, ...base, server_updated_at: ts('2026-06-01') });
    const { db, engine } = device(server);
    await engine.sync();
    // Beitritt: Haushalt (Januar) und die Mitgliedschaft des Eigentümers (Januar) sind älter, nur die eigene ist neu
    server.table('households').set(SHARED, { id: SHARED, name: 'Familie', created_by: OTHER, ...base, server_updated_at: ts('2026-01-01') });
    server.table('household_members').set('bbbbbbbb-0000-4000-8000-00000000000b', { id: 'bbbbbbbb-0000-4000-8000-00000000000b', household_id: SHARED, user_id: OTHER, role: 'owner', created_by: OTHER, ...base, server_updated_at: ts('2026-01-01') });
    server.table('household_members').set(MEMBERSHIP, { id: MEMBERSHIP, household_id: SHARED, user_id: USER, role: 'member', created_by: USER, ...base, server_updated_at: ts('2026-07-01') });

    await engine.sync();
    expect(await db.rows('households').get(SHARED)).toBeUndefined();

    await resetFoundationCursors(db);
    await engine.sync();
    expect((await db.rows('households').get(SHARED))?.name).toBe('Familie');
    expect(await db.rows('household_members').where('household_id').equals(SHARED).count()).toBe(2);
    expect((await myHouseholds(db, USER)).map((h) => h.name)).toContain('Familie');
  });
});
