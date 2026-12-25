import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HomebaseDB } from '@/shared/db/database';
import { cleanDeletedHouseholds, rememberCleanup, type CleanAnswer } from './cleanHousehold';
import { foundationTables } from './tables';

const USER = '11111111-1111-4111-8111-111111111111';
const GONE = '33333333-3333-4333-8333-333333333333';
const MINUTE = 60_000;
let db: HomebaseDB;
let counter = 0;
beforeEach(() => {
  db = new HomebaseDB(`clean-test-${++counter}`, foundationTables);
});
afterEach(async () => {
  db.close();
  await db.delete();
});
const answering = (...answers: CleanAnswer[]) => vi.fn(async (_id: string) => answers.shift() ?? 'failed');
const member = (deleted_at: string | null) =>
  db.rows('household_members').put({ id: '44444444-4444-4444-8444-444444444444', household_id: GONE, user_id: USER, role: 'owner', deleted_at } as never);
const household = (deleted_at: string | null) => db.rows('households').put({ id: GONE, name: 'Probe', deleted_at } as never);

describe('Fotos eines gelöschten Haushalts', () => {
  it('ohne Vormerkung wird nie etwas verlangt (nichts rückwirkend)', async () => {
    const request = answering('ok');
    await member('2026-01-01T00:00:00Z');
    await cleanDeletedHouseholds(db, USER, request);
    expect(request).not.toHaveBeenCalled();
  });

  it('einmal erledigt, dann vergessen', async () => {
    const request = answering('ok');
    await rememberCleanup(db, GONE, 0);
    await cleanDeletedHouseholds(db, USER, request, MINUTE * 11);
    await cleanDeletedHouseholds(db, USER, request, MINUTE * 60);
    expect(request.mock.calls).toEqual([[GONE]]);
  });

  it('nach einem Fehlschlag später noch einmal, nicht bei jedem Abgleich', async () => {
    const request = answering('failed', 'ok');
    const start = Date.now();
    await rememberCleanup(db, GONE, start);
    await cleanDeletedHouseholds(db, USER, request, start);
    await cleanDeletedHouseholds(db, USER, request, start + MINUTE);
    expect(request).toHaveBeenCalledTimes(1);
    await cleanDeletedHouseholds(db, USER, request, start + 11 * MINUTE);
    await cleanDeletedHouseholds(db, USER, request, start + 30 * MINUTE);
    expect(request).toHaveBeenCalledTimes(2);
  });

  it('besteht der Haushalt noch, wird nichts verlangt und die Vormerkung verfällt', async () => {
    const request = answering('ok', 'ok');
    const start = Date.now();
    await household(null);
    await member(null);
    await rememberCleanup(db, GONE, start);
    await cleanDeletedHouseholds(db, USER, request, start + MINUTE);
    // das Löschen lief noch: beim nächsten Abgleich ist der Haushalt weg
    await member('2026-01-01T00:00:00Z');
    await cleanDeletedHouseholds(db, USER, request, start + 2 * MINUTE);
    expect(request).toHaveBeenCalledTimes(1);
    // gescheitert: nach einer Stunde vergessen
    await member(null);
    await rememberCleanup(db, GONE, start);
    await cleanDeletedHouseholds(db, USER, request, start + 61 * MINUTE);
    await member('2026-01-01T00:00:00Z');
    await cleanDeletedHouseholds(db, USER, request, start + 90 * MINUTE);
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('vom Server abgelehnt oder nach 30 Tagen: aufgeben', async () => {
    const request = answering('not_allowed');
    const start = Date.now();
    await rememberCleanup(db, GONE, start);
    await cleanDeletedHouseholds(db, USER, request, start);
    await cleanDeletedHouseholds(db, USER, request, start + 60 * MINUTE);
    expect(request).toHaveBeenCalledTimes(1);
    await rememberCleanup(db, GONE, start);
    await cleanDeletedHouseholds(db, USER, request, start + 31 * 24 * 60 * MINUTE);
    expect(await db._meta.count()).toBe(0);
    expect(request).toHaveBeenCalledTimes(1);
  });
});
