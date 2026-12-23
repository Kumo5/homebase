import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { HomebaseDB } from '@/shared/db/database';
import { createRow, putRow } from '@/shared/db/repository';
import { AppError, toUserMessage } from '@/shared/errors/errors';
import { t } from '@/shared/i18n';
import { TransportError, type SyncRow, type SyncTableConfig } from '@/shared/sync/types';
import { householdMembers, ownDisplayName } from './households';
import {
  InviteError,
  clearPendingInvite,
  formatInviteCode,
  inviteErrorMessage,
  inviteLink,
  shareMessage,
  isInviteCodeShape,
  normalizeInviteCode,
  openInvitations,
  readPendingInvite,
  rememberPendingInvite,
} from './invitations';
import { foundationTables } from './tables';

/** Phase 7b/7c: Einladungscodes, Mitgliederliste, Gast-Sperre beim Schreiben */

const ME = '11111111-1111-4111-8111-111111111111';
const OTHER = '55555555-5555-4555-8555-555555555555';
const THIRD = '66666666-6666-4666-8666-666666666666';
const SHARED = '33333333-3333-4333-8333-333333333333';

const itemsTable: SyncTableConfig = {
  name: 'items',
  scope: 'household',
  indexes: ['household_id'],
  schema: z.looseObject({ id: z.uuid() }) as unknown as z.ZodType<SyncRow>,
};
const tables = [...foundationTables, itemsTable];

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

function localDb(): HomebaseDB {
  const db = new HomebaseDB(`invitations-${++counter}`, tables);
  db.userId = ME;
  openDbs.push(db);
  return db;
}

async function membership(db: HomebaseDB, id: string, userId: string, role: string, extra: Record<string, unknown> = {}) {
  // so, wie die Sync-Engine sie herunterlädt (direkt in die Tabelle, ohne Outbox)
  await db.rows('household_members').put({ id, household_id: SHARED, user_id: userId, role, created_by: OTHER, ...base, ...extra });
}

describe('Einladungscodes', () => {
  it('Kleinschreibung, Leerzeichen und Bindestriche sind egal', () => {
    expect(normalizeInviteCode(' abcd-efgh jk23 ')).toBe('ABCDEFGHJK23');
    expect(formatInviteCode('abcdefghjk23')).toBe('ABCD-EFGH-JK23');
    expect(isInviteCodeShape('abcd-efgh-jk23')).toBe(true);
  });

  it('nur 12 Zeichen aus dem Alphabet ohne I, O, 0 und 1', () => {
    expect(isInviteCodeShape('ABCD-EFGH-JK2')).toBe(false);
    expect(isInviteCodeShape('ABCD-EFGH-JK20')).toBe(false);
    expect(isInviteCodeShape('IBCD-EFGH-JK23')).toBe(false);
  });

  it('Link führt auf die Einladungsseite der App', () => {
    expect(inviteLink('abcdefghjk23', 'https://kumo5.github.io/homebase/')).toBe(
      'https://kumo5.github.io/homebase/#/einladung?code=ABCD-EFGH-JK23',
    );
  });

  it('Teilen-Text enthält Link und Browser-Hinweis', () => {
    const text = shareMessage('Familie', 'ABCD-EFGH-JK23', 'https://kumo5.github.io/homebase/#/einladung?code=ABCD-EFGH-JK23');
    expect(text).toContain('„Familie“');
    expect(text).toContain('\nhttps://kumo5.github.io/homebase/#/einladung?code=ABCD-EFGH-JK23\n');
    expect(text).toMatch(/Chrome \(Android\) oder Safari \(iPhone\), nicht in WhatsApp/);
  });

  it('Code wird bis nach dem Anmelden gemerkt, ungültige Werte zählen nicht', () => {
    const store = new Map<string, string>();
    const storage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    };
    rememberPendingInvite('abcd-efgh-jk23', storage);
    expect(readPendingInvite(storage)).toBe('ABCDEFGHJK23');
    clearPendingInvite(storage);
    expect(readPendingInvite(storage)).toBeNull();
    rememberPendingInvite('kaputt', storage);
    expect(readPendingInvite(storage)).toBeNull();
  });

  it('offene Einladungen: ohne benutzte, zurückgezogene und abgelaufene, neueste zuerst', () => {
    const now = new Date('2026-12-20T12:00:00Z');
    const row = (id: string, extra: Record<string, unknown>) => ({
      id,
      role: 'member' as const,
      label: null,
      created_at: `2026-12-${id}T10:00:00Z`,
      expires_at: '2026-12-27T10:00:00Z',
      used_at: null,
      revoked_at: null,
      ...extra,
    });
    const result = openInvitations(
      [
        row('10', {}),
        row('11', { used_at: '2026-12-12T10:00:00Z' }),
        row('12', { revoked_at: '2026-12-12T10:00:00Z' }),
        row('13', { expires_at: '2026-12-20T11:59:00Z' }),
        row('14', {}),
      ],
      now,
    );
    expect(result.map((r) => r.id)).toEqual(['14', '10']);
  });

  it('Fehler der Datenbank und der Serverfunktion werden verständlich', () => {
    expect(inviteErrorMessage(new InviteError('invitation_used'))).toBe(t('invite.error.invitation_used'));
    expect(inviteErrorMessage(new TransportError('permanent', 'last_owner', { code: 'last_owner' }))).toBe(
      t('invite.error.last_owner'),
    );
    expect(inviteErrorMessage(new TransportError('offline', 'offline'))).toBe(t('households.error.offline'));
    expect(inviteErrorMessage(new Error('irgendwas'))).toBe(t('households.error.generic'));
  });
});

describe('Mitgliederliste', () => {
  it('du zuerst, dann nach Rolle; ehemalige Mitglieder fehlen; eigener Name aus dem Profil', async () => {
    const db = localDb();
    await membership(db, 'a0000000-0000-4000-8000-000000000001', OTHER, 'owner', { display_name: 'Bea' });
    await membership(db, 'a0000000-0000-4000-8000-000000000002', THIRD, 'guest');
    await membership(db, 'a0000000-0000-4000-8000-000000000003', ME, 'member');
    await membership(db, 'a0000000-0000-4000-8000-000000000004', '77777777-7777-4777-8777-777777777777', 'member', {
      deleted_at: '2026-02-01T00:00:00.000Z',
    });
    await db.rows('profiles').put({ id: ME, display_name: 'Jan', default_household_id: null, settings: {}, ...base });

    const members = await householdMembers(db, SHARED, ME);
    expect(members.map((m) => [m.name, m.role, m.isMe])).toEqual([
      ['Jan', 'member', true],
      ['Bea', 'owner', false],
      [null, 'guest', false],
    ]);
  });

  it('Name für die Begrüßung: aktiver Haushalt, sonst ein anderer, nie aus dem Profil (E-Mail-Teil)', async () => {
    const db = localDb();
    const OWN = 'c0000000-0000-4000-8000-000000000001';
    await db.rows('profiles').put({ id: ME, display_name: 'alex.muster', default_household_id: null, settings: {}, ...base });
    await membership(db, 'a0000000-0000-4000-8000-000000000001', ME, 'owner', { household_id: OWN });
    await membership(db, 'a0000000-0000-4000-8000-000000000002', OTHER, 'owner', { display_name: 'Kim' });
    expect(await ownDisplayName(db, SHARED, ME)).toBeNull();
    await membership(db, 'a0000000-0000-4000-8000-000000000003', ME, 'member', { display_name: ' Alex ' });
    expect(await ownDisplayName(db, SHARED, ME)).toBe('Alex');
    expect(await ownDisplayName(db, OWN, ME)).toBe('Alex');
    await db.rows('household_members').update('a0000000-0000-4000-8000-000000000003', { deleted_at: '2026-02-01T00:00:00.000Z' });
    expect(await ownDisplayName(db, OWN, ME)).toBeNull();
  });

  it('gelöschtes Konto: erscheint zuletzt als Ehemaliges Mitglied, früher Ausgetretene nicht', async () => {
    const db = localDb();
    const row = (n: number, extra: Record<string, unknown>) => ({
      id: `b0000000-0000-4000-8000-00000000000${n}`,
      household_id: SHARED,
      user_id: null,
      role: 'owner',
      display_name: null,
      created_by: ME,
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
      server_updated_at: '2026-01-01T00:00:00Z',
      deleted_at: '2026-01-02T00:00:00Z',
      ...extra,
    });
    const rows = [row(1, { account_deleted_at: '2026-01-02T00:00:00Z' }), row(2, { account_deleted_at: null })];
    // Die Sync-Engine überspringt ungültige Zeilen: Ein leeres user_id muss durchkommen
    const schema = foundationTables.find((x) => x.name === 'household_members')!.schema;
    for (const r of rows) await db.rows('household_members').put(schema.parse(r));
    await membership(db, 'a0000000-0000-4000-8000-000000000003', ME, 'guest');
    const members = await householdMembers(db, SHARED, ME);
    expect(members.map((m) => [m.isMe, m.former])).toEqual([
      [true, false],
      [false, true],
    ]);
  });
});

describe('Update auf Version 7', () => {
  it('lädt die Mitgliedschaften einmal neu, alles andere bleibt', async () => {
    const name = `invitations-${++counter}`;
    const old = new HomebaseDB(name, tables, 6);
    await old._sync_state.bulkPut([
      { table: 'household_members', cursor: '2026-01-01', last_success_at: '2026-01-01' },
      { table: `items@${SHARED}`, cursor: '2026-01-01', last_success_at: '2026-01-01' },
    ]);
    await membership(old, 'a0000000-0000-4000-8000-000000000003', ME, 'member');
    old.close();
    const db = new HomebaseDB(name, tables);
    openDbs.push(db);
    expect((await db._sync_state.toArray()).map((s) => s.table)).toEqual([`items@${SHARED}`]);
    expect(await db.rows('household_members').count()).toBe(1);
  });
});

describe('Gast-Sperre', () => {
  it('als Gast lässt sich im Haushalt nichts speichern, nichts landet in der Warteschlange', async () => {
    const db = localDb();
    await membership(db, 'a0000000-0000-4000-8000-000000000003', ME, 'guest');
    const attempt = createRow(db, 'items', { name: 'Milch' }, { userId: ME, householdId: SHARED });
    await expect(attempt).rejects.toBeInstanceOf(AppError);
    await attempt.catch((error: unknown) => expect(toUserMessage(error)).toBe(t('guest.readOnly')));
    expect(await db.rows('items').count()).toBe(0);
    expect(await db._outbox.count()).toBe(0);
  });

  it('als Mitglied klappt es, und nach dem Wechsel vom Gast zum Mitglied auch', async () => {
    const db = localDb();
    await membership(db, 'a0000000-0000-4000-8000-000000000003', ME, 'guest');
    await membership(db, 'a0000000-0000-4000-8000-000000000003', ME, 'member');
    await createRow(db, 'items', { name: 'Milch' }, { userId: ME, householdId: SHARED });
    expect(await db.rows('items').count()).toBe(1);
  });

  it('ein Gast-Recht eines anderen Kontos sperrt nicht', async () => {
    const db = localDb();
    await membership(db, 'a0000000-0000-4000-8000-000000000001', OTHER, 'guest');
    await putRow(db, 'items', { id: 'b0000000-0000-4000-8000-000000000001', household_id: SHARED, ...base });
    expect(await db.rows('items').count()).toBe(1);
  });
});
