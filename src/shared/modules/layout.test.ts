import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { HomebaseDB } from '@/shared/db/database';
import { foundationTables } from '@/shared/household/tables';
import { personalHouseholdId } from '@/shared/household/ids';
import { ensurePersonalHousehold } from '@/shared/household/bootstrap';
import { createSyncEngine } from '@/shared/sync/engine';
import { FakeServer } from '@/shared/sync/testing/fakeServer';
import { ADD_ITEM, changeHome, changeLayout, currentSide, defaultSide, fullOrder, homeLayout, homeOrder, mergeOrder, nextSide, nowKnown, PAD_RESET, phoneOrderOf, phoneSizeOf, phoneSizes, readLayout, SEARCH_TILE, sortBySaved, tileSizeOf, TODAY_TILE, toggleId, type Layout } from './layout';

const ME = '11111111-1111-4111-8111-111111111111';
const HOME = { tilesToday: false, tileSizes: {}, tileSpots: {}, phoneOrder: [], phoneHidden: [], phoneSizes: {}, phoneSpots: {}, phoneColumns: 4, phoneMarks: true, phoneToday: false };
const PAD = { padOrder: null, padHidden: null, padSizes: null, padSpots: null, padColumns: null, padMarks: null, padToday: null };
const STANDARD = { financeBudgets: true, newsSeen: '', newsHint: true, introDone: false, ...PAD, ...HOME, tileOrder: [], hiddenTiles: [], side: null, sideKnown: null };

let counter = 0;
const open: HomebaseDB[] = [];
function freshDb() {
  const db = new HomebaseDB(`layout-test-${++counter}`, foundationTables);
  open.push(db);
  return db;
}
afterEach(async () => {
  for (const db of open.splice(0)) await db.delete();
});

const profile = (settings: Record<string, unknown>) => ({
  id: ME,
  display_name: 'Kim',
  default_household_id: null,
  settings,
  created_at: '2026-12-01T00:00:00.000Z',
  updated_at: '2026-12-01T00:00:00.000Z',
});

describe('readLayout', () => {
  it('nichts gespeichert oder beschädigt: Standard', () => {
    const broken = { tileOrder: 'a', hiddenTiles: [1], bar: {}, phoneOrder: 3, phoneHidden: 'x', phoneMarks: 'nein', phoneToday: 1, tilesToday: null, phoneColumns: 6, tileSizes: ['large'] };
    for (const value of [undefined, null, 'x', [], {}, { layout: 5 }, { layout: broken }]) {
      expect(readLayout(value)).toEqual(STANDARD);
    }
  });
  it('ein kaputtes Feld verdirbt die anderen nicht, Doppelte fallen weg', () => {
    expect(readLayout({ layout: { tileOrder: ['a', 'b', 'a'], hiddenTiles: 7, phoneSizes: 'x', bar: [] } })).toEqual({ ...STANDARD, tileOrder: ['a', 'b'] });
  });
  it('feste Plätze: nur ganze Zahlen im Raster, sonst gilt wieder die Reihenfolge', () => {
    const good = { 4: { notes: [2, 1] } };
    expect(readLayout({ layout: { phoneSpots: good } }).phoneSpots).toEqual(good);
    for (const bad of ['x', { 4: { notes: [-1, 0] } }, { 4: { notes: [0.5, 0] } }, { 4: { notes: [1] } }, { 4: { notes: [1e9, 0] } }]) {
      expect(readLayout({ layout: { phoneSpots: bad, padSpots: bad, tileSpots: bad } })).toEqual(STANDARD);
    }
  });
});

describe('Kachelgröße', () => {
  const calendar = { id: 'calendar', tileSizes: ['small', 'wide', 'large'], tileStart: 'wide' } as const;
  it('ohne eigene Wahl gilt die Startgröße, sonst die gewählte', () => {
    expect(tileSizeOf(calendar, {})).toBe('wide');
    expect(tileSizeOf(calendar, { calendar: 'small' })).toBe('small');
    expect(tileSizeOf({ id: 'finance', tileSizes: calendar.tileSizes }, {})).toBe('small');
  });
  it('was der Bereich nicht anbietet oder die App nicht kennt, zählt nicht', () => {
    expect(tileSizeOf({ id: 'notes' }, { notes: 'large' })).toBe('small');
    expect(tileSizeOf(calendar, { calendar: 'riesig' })).toBe('wide');
  });
});

describe('Homescreen am iPad', () => {
  const phone = readLayout({ layout: { phoneOrder: ['notes', 'tasks'], phoneHidden: ['pantry'], phoneSizes: { tasks: 'widget' }, phoneColumns: 5, phoneMarks: false, phoneToday: true } });
  it('folgt dem Handy, solange es nichts Eigenes hat, nur die Spalten nicht', () => {
    expect(homeLayout(phone, 'pad')).toEqual({ ...homeLayout(phone, 'phone'), columns: 6 });
  });
  it('folgt den festen Plätzen vom Handy nicht, nur dessen Reihenfolge', () => {
    const placed = { ...phone, ...changeHome(phone, 'phone', { spots: { 5: { tasks: [3, 0] } } }) };
    expect(homeLayout(placed, 'phone').spots).toEqual({ 5: { tasks: [3, 0] } });
    expect(homeLayout(placed, 'pad').spots).toEqual({});
  });
  it('die erste Änderung macht alles zur eigenen Anordnung, danach stört das Handy nicht mehr', () => {
    const own = { ...phone, ...changeHome(phone, 'pad', { sizes: { tasks: 'large' } }) };
    expect(own).toEqual({ ...phone, padOrder: ['notes', 'tasks'], padHidden: ['pantry'], padSizes: { tasks: 'large' }, padSpots: {}, padColumns: 6, padMarks: false, padToday: true });
    const later = { ...own, ...changeHome(own, 'phone', { order: ['tasks'], today: false }) };
    expect(homeLayout(later, 'pad')).toEqual(homeLayout(own, 'pad'));
    expect(homeLayout(later, 'phone')).toMatchObject({ order: ['tasks'], today: false, sizes: { tasks: 'widget' } });
  });
  it('spätere Änderungen speichern nur das Geänderte', () => {
    const own = { ...phone, ...changeHome(phone, 'pad', {}) };
    expect(changeHome(own, 'pad', { columns: 7 })).toEqual({ padColumns: 7 });
    expect(changeHome(phone, 'phone', { columns: 3 })).toEqual({ phoneColumns: 3 });
  });
  it('„Wie am Handy“ lässt das iPad wieder dem Handy folgen', () => {
    const own = { ...phone, ...changeHome(phone, 'pad', { order: [], columns: 5 }) };
    expect({ ...own, ...PAD_RESET }).toEqual(phone);
  });
  it('Handy und iPad haben dieselben Größen', () => {
    const tasks = { id: 'tasks', hasWidget: true };
    expect(phoneSizes(tasks)).toEqual(['icon', 'widget', 'wide', 'large']);
    expect(phoneSizeOf(tasks, { tasks: 'large' })).toBe('large');
    expect(phoneSizeOf({ id: 'x', hasWidget: false }, { x: 'wide' })).toBe('icon');
    expect(phoneSizeOf(tasks, { tasks: 'riesig' })).toBe('icon');
  });
  it('die Suche mit Knöpfen gibt es nur, wenn man etwas eintragen darf', () => {
    const search = { id: SEARCH_TILE, hasWidget: false };
    expect(phoneSizeOf(search, { [SEARCH_TILE]: 'tall' })).toBe('tall');
    expect(phoneSizeOf(search, { [SEARCH_TILE]: 'tall' }, false)).toBe('bar');
  });
});

describe('Reihenfolge', () => {
  it('neue Bereiche kommen ans Ende', () => {
    expect(sortBySaved([{ id: 'a' }, { id: 'b' }, { id: 'neu' }], ['b', 'a']).map((x) => x.id)).toEqual(['b', 'a', 'neu']);
  });
  it('Ausgeblendetes und Unbekanntes behält beim Verschieben seinen Platz', () => {
    expect(mergeOrder(fullOrder(['a', 'versteckt', 'b'], ['a', 'b', 'c']), ['c', 'a', 'b'])).toEqual(['c', 'versteckt', 'a', 'b']);
  });
  it('toggleId ohne Doppelte', () => {
    expect(toggleId(['a'], 'a', true)).toEqual(['a']);
    expect(toggleId(['a', 'b'], 'a', false)).toEqual(['b']);
  });
});

describe('Suche auf der Startseite', () => {
  it('steht ohne eigenen Platz ganz oben, auch über einer schon eigenen Reihenfolge', () => {
    expect(homeOrder([], ['a', SEARCH_TILE])).toEqual([SEARCH_TILE, 'a']);
    expect(homeOrder(['b', 'a'], [SEARCH_TILE, 'a', 'b'])).toEqual([SEARCH_TILE, 'b', 'a']);
  });
  it('bleibt, wo man sie hinschiebt', () => {
    const moved = mergeOrder(homeOrder(['b', 'a'], [SEARCH_TILE, 'a', 'b']), ['b', SEARCH_TILE, 'a']);
    expect(homeOrder(moved, [SEARCH_TILE, 'a', 'b'])).toEqual(['b', SEARCH_TILE, 'a']);
  });
  it('„Heute“ steht ohne eigenen Platz direkt unter der Suche', () => {
    expect(homeOrder([], [SEARCH_TILE, 'a', TODAY_TILE])).toEqual([SEARCH_TILE, TODAY_TILE, 'a']);
    expect(homeOrder(['b', SEARCH_TILE, 'a'], [SEARCH_TILE, 'a', 'b', TODAY_TILE])).toEqual(['b', SEARCH_TILE, TODAY_TILE, 'a']);
    expect(homeOrder(['a', TODAY_TILE], [SEARCH_TILE, 'a', TODAY_TILE])).toEqual([SEARCH_TILE, 'a', TODAY_TILE]);
  });
  it('mischt sich nicht in andere Reihenfolgen ein', () => expect(homeOrder(['b'], ['a', 'b'])).toEqual(['b', 'a']));
});

describe('Startseite am Handy', () => {
  const areas = ['shopping', 'tasks', 'notes'];
  it('noch nie angepasst: Suche oben, „Heute“ darunter, „Neu“ am Ende', () => {
    expect(phoneOrderOf([], areas)).toEqual([SEARCH_TILE, TODAY_TILE, ...areas, ADD_ITEM]);
  });
  it('vor dieser Änderung angepasst: Die Reihenfolge der Bereiche bleibt', () => {
    expect(phoneOrderOf(['notes', 'shopping', 'tasks'], areas)).toEqual([SEARCH_TILE, TODAY_TILE, 'notes', 'shopping', 'tasks', ADD_ITEM]);
  });
  it('selbst Verschobenes bleibt, wo es ist', () => {
    const mine = ['notes', ADD_ITEM, SEARCH_TILE, 'shopping', TODAY_TILE, 'tasks'];
    expect(phoneOrderOf(mine, areas)).toEqual(mine);
  });
  it('Form: Startform, selbst gewählte, und was es für das Element nicht gibt, zählt nicht', () => {
    const area = { id: 'notes', hasWidget: true };
    expect(phoneSizeOf(area, {})).toBe('icon');
    expect(phoneSizeOf(area, { notes: 'widget' })).toBe('widget');
    expect(phoneSizeOf({ id: 'notes', hasWidget: false }, { notes: 'widget' })).toBe('icon');
    expect(phoneSizeOf({ id: SEARCH_TILE, hasWidget: false }, {})).toBe('bar');
    expect(phoneSizeOf({ id: TODAY_TILE, hasWidget: false }, {})).toBe('full');
    expect(phoneSizeOf({ id: TODAY_TILE, hasWidget: false }, { [TODAY_TILE]: 'compact' })).toBe('compact');
    expect(phoneSizeOf({ id: ADD_ITEM, hasWidget: false }, {})).toBe('icon');
    expect(phoneSizeOf({ id: ADD_ITEM, hasWidget: false }, { [ADD_ITEM]: 'wide' })).toBe('wide');
  });
});

describe('Seitenleiste', () => {
  const modules = [
    { id: 'tasks', nav: 'primary' as const, order: 20 },
    { id: 'notes', nav: 'more' as const, order: 30 },
    { id: 'pantry', nav: 'more' as const, order: 10 },
    { id: 'shopping', nav: 'primary' as const, order: 10 },
    { id: 'settings', nav: 'home' as const, order: 99 },
  ];
  it('noch nie angepasst: alle Bereiche ohne Einstellungen', () => {
    expect(defaultSide(modules)).toEqual(['shopping', 'tasks', 'pantry', 'notes']);
  });
  it('hier abgeschaltete und unbekannte Bereiche behalten ihren Platz', () => {
    const here = modules.filter((m) => m.id !== 'tasks');
    expect(nextSide(here, ['shopping', 'tasks', 'neu', 'pantry'], ['pantry', 'shopping'])).toEqual(['pantry', 'tasks', 'neu', 'shopping']);
  });
  it('herausnehmen und wieder hineinlegen (ans Ende)', () => {
    expect(nextSide(modules, ['a', 'shopping', 'tasks'], ['tasks'])).toEqual(['a', 'tasks']);
    expect(nextSide(modules, ['a', 'tasks'], ['tasks', 'shopping'])).toEqual(['a', 'tasks', 'shopping']);
    expect(nextSide(modules, ['tasks'], [])).toEqual([]);
  });
});

describe('Neue Bereiche nach einem Update', () => {
  const before = [
    { id: 'shopping', nav: 'primary' as const, order: 10 },
    { id: 'tasks', nav: 'primary' as const, order: 20 },
    { id: 'notes', nav: 'more' as const, order: 30 },
  ];
  const after = [...before, { id: 'finance', nav: 'more' as const, order: 40 }, { id: 'recipes', nav: 'more' as const, order: 50 }];
  const bars = (change: object) => ({ side: null, sideKnown: null, ...change });

  it('erscheinen in der angepassten Seitenleiste am Ende, früher Entferntes bleibt weg', () => {
    const mine = bars({ side: ['notes', 'shopping'], sideKnown: nowKnown(null, before) });
    expect(currentSide(mine, before)).toEqual(['notes', 'shopping']);
    expect(currentSide(mine, after)).toEqual(['notes', 'shopping', 'finance', 'recipes']);
  });
  it('einmal herausgenommen, bleiben sie weg', () => {
    const now = currentSide(bars({ side: ['notes'], sideKnown: nowKnown(null, before) }), after);
    const side = nextSide(after, now, now.filter((id) => id !== 'finance'));
    expect(currentSide(bars({ side, sideKnown: nowKnown(null, after) }), after)).toEqual(['notes', 'recipes']);
  });
  it('auf diesem Gerät abgeschaltet: Der neue Bereich bleibt für andere Geräte in der Leiste', () => {
    const now = currentSide(bars({ side: ['notes', 'tasks'], sideKnown: nowKnown(null, before) }), after);
    const here = after.filter((m) => m.id !== 'finance');
    expect(nextSide(here, now, ['tasks', 'notes', 'recipes'])).toEqual(['tasks', 'notes', 'finance', 'recipes']);
  });
  it('ein Gerät mit älterer Version vergisst nicht, was schon bekannt war', () => {
    expect(nowKnown(nowKnown(null, after), before)).toContain('finance');
  });
});

describe('changeLayout', () => {
  it('ändert nur die Anordnung, behält andere Einstellungen und merkt die Zeile zum Hochladen vor', async () => {
    const db = freshDb();
    await db.rows('profiles').put(profile({ anderes: 1, layout: { bar: ['a'], spaeter: true } }));
    await changeLayout(db, ME, () => ({ hiddenTiles: ['notes'] }));
    const row = (await db.rows('profiles').get(ME))!;
    expect(row.settings).toEqual({
      anderes: 1,
      layout: { bar: ['a'], spaeter: true, hiddenTiles: ['notes'], at: { hiddenTiles: expect.any(String) } },
    });
    expect(row.display_name).toBe('Kim');
    expect(row.updated_at > '2026-12-01T00:00:00.000Z').toBe(true);
    expect(await db._outbox.toArray()).toMatchObject([{ table: 'profiles', row_id: ME }]);
  });
  it('schnelle Änderungen hintereinander gehen nicht verloren', async () => {
    const db = freshDb();
    await db.rows('profiles').put(profile({}));
    await Promise.all(
      ['a', 'b', 'c'].map((id) => changeLayout(db, ME, (l) => ({ hiddenTiles: toggleId(l.hiddenTiles, id, true) }))),
    );
    expect(readLayout((await db.rows('profiles').get(ME))!.settings).hiddenTiles).toEqual(['a', 'b', 'c']);
  });
  it('ohne Profil wird nichts angelegt', async () => {
    const db = freshDb();
    await expect(changeLayout(db, ME, () => ({ tileOrder: [] }))).rejects.toThrow();
    expect(await db.rows('profiles').count()).toBe(0);
    expect(await db._outbox.count()).toBe(0);
  });
});

describe('Zwei Geräte desselben Kontos', () => {
  function device(server: FakeServer) {
    const db = freshDb();
    const engine = createSyncEngine({
      db,
      transport: server.transportFor(ME),
      tables: foundationTables,
      getHouseholdIds: () => [personalHouseholdId(ME)],
    });
    const start = () => ensurePersonalHousehold({ db, userId: ME, email: 'kim@example.org', pull: () => engine.sync() });
    const layout = async () => readLayout((await db.rows('profiles').get(ME))!.settings);
    return { db, engine, start, layout };
  }
  const at = (time: string) => new Date(`2026-12-23T${time}Z`);

  async function two() {
    const server = new FakeServer({ profiles: ['created_at'] });
    const [pc, phone] = [device(server), device(server)];
    await pc.start();
    await pc.engine.sync();
    await phone.start();
    await phone.engine.sync();
    return { server, pc, phone };
  }

  it.each([
    ['Handy später', '10:00:00', '10:00:30'],
    ['Handy früher (offline)', '10:00:30', '10:00:00'],
  ])('Kacheln am PC, Symbole am Handy: beides bleibt (%s)', async (_name, pcTime, phoneTime) => {
    const { server, pc, phone } = await two();
    await changeLayout(pc.db, ME, () => ({ tileOrder: ['b', 'a'] }), at(pcTime));
    await changeLayout(phone.db, ME, () => ({ phoneOrder: ['notes'] }), at(phoneTime));
    await pc.engine.sync();
    expect((await phone.engine.sync()).ok).toBe(true);
    await pc.engine.sync();
    const expected = { ...STANDARD, tileOrder: ['b', 'a'], phoneOrder: ['notes'] };
    expect(await phone.layout()).toEqual(expected);
    expect(await pc.layout()).toEqual(expected);
    expect(readLayout(server.table('profiles').get(ME)!.settings)).toEqual(expected);
    expect((await phone.db._outbox.count()) + (await pc.db._outbox.count())).toBe(0);
  });

  it('zwei iPads: Die erste Änderung am zweiten verdrängt nicht die Reihenfolge vom ersten', async () => {
    const { pc: one, phone: two_ } = await two();
    await changeLayout(one.db, ME, (l) => changeHome(l, 'pad', { order: ['notes', 'tasks'] }), at('10:00:00'));
    await changeLayout(two_.db, ME, (l) => changeHome(l, 'pad', { columns: 7 }), at('10:01:00'));
    await one.engine.sync();
    await two_.engine.sync();
    await one.engine.sync();
    for (const layout of [await one.layout(), await two_.layout()]) expect(layout).toMatchObject({ padOrder: ['notes', 'tasks'], padColumns: 7 });
  });

  it('Seitenleiste am PC und Größen am Handy: beide bleiben', async () => {
    const { pc, phone } = await two();
    await changeLayout(pc.db, ME, () => ({ side: ['notes', 'tasks'] }), at('10:00:00'));
    await changeLayout(phone.db, ME, () => ({ phoneSizes: { shopping: 'widget' } }), at('10:01:00'));
    await pc.engine.sync();
    await phone.engine.sync();
    await pc.engine.sync();
    for (const layout of [await pc.layout(), await phone.layout()]) expect(layout).toMatchObject({ phoneSizes: { shopping: 'widget' }, side: ['notes', 'tasks'] });
  });

  it('am PC entfernter neuer Bereich kommt nicht zurück, wenn ein älteres Gerät danach die Leiste ändert', async () => {
    const { pc, phone } = await two();
    await changeLayout(pc.db, ME, () => ({ side: ['notes'], sideKnown: ['notes', 'tasks', 'finance'] }), at('10:00:00'));
    await changeLayout(phone.db, ME, () => ({ side: ['tasks'], sideKnown: ['notes', 'tasks'] }), at('10:01:00'));
    await pc.engine.sync();
    await phone.engine.sync();
    expect(await phone.layout()).toMatchObject({ side: ['tasks'], sideKnown: ['notes', 'tasks', 'finance'] });
  });

  it('frühere Handy-Leiste und Begrüßungsname bleiben im Profil unberührt, auch wenn ein Gerät mit älterer Version sie noch ändert', async () => {
    const { server, pc, phone } = await two();
    const old = (change: object) => change as Partial<Layout>;
    await changeLayout(phone.db, ME, () => old({ bar: ['notes'], name: 'Alex' }), at('10:00:00'));
    await changeLayout(pc.db, ME, () => ({ tileOrder: ['b'] }), at('10:01:00'));
    await phone.engine.sync();
    await pc.engine.sync();
    await phone.engine.sync();
    expect(server.table('profiles').get(ME)!.settings).toMatchObject({ layout: { bar: ['notes'], name: 'Alex', tileOrder: ['b'] } });
    expect(await phone.layout()).toEqual({ ...STANDARD, tileOrder: ['b'] });
  });

  it('Kachelgrößen vom PC und Symbolgröße vom Handy: beide bleiben', async () => {
    const { pc, phone } = await two();
    await changeLayout(pc.db, ME, (l) => ({ tileSizes: { ...l.tileSizes, finance: 'large' } }), at('10:01:00'));
    await changeLayout(phone.db, ME, () => ({ phoneColumns: 5 }), at('10:00:00'));
    await pc.engine.sync();
    await phone.engine.sync();
    await pc.engine.sync();
    for (const layout of [await pc.layout(), await phone.layout()]) expect(layout).toMatchObject({ tileSizes: { finance: 'large' }, phoneColumns: 5 });
  });

  it('dasselbe Feld auf beiden: die neuere Änderung gilt überall', async () => {
    const { pc, phone } = await two();
    await changeLayout(pc.db, ME, () => ({ phoneOrder: ['neu'] }), at('10:01:00'));
    await changeLayout(phone.db, ME, () => ({ phoneOrder: ['alt'] }), at('10:00:00'));
    await pc.engine.sync();
    await phone.engine.sync();
    await pc.engine.sync();
    expect((await phone.layout()).phoneOrder).toEqual(['neu']);
    expect((await pc.layout()).phoneOrder).toEqual(['neu']);
    expect(await phone.db._outbox.count()).toBe(0);
  });

  it('neues Gerät, dessen erster Abgleich scheiterte, überschreibt das echte Profil nicht', async () => {
    const { server, pc } = await two();
    await changeLayout(pc.db, ME, () => ({ tileOrder: ['b', 'a'] }), at('10:00:00'));
    await pc.engine.sync();
    server.table('profiles').set(ME, { ...server.table('profiles').get(ME)!, display_name: 'Kim echt' });
    const late = device(server);
    server.offline = true;
    await late.start();
    await changeLayout(late.db, ME, () => ({ phoneOrder: ['notes'] }), at('11:00:00'));
    server.offline = false;
    await late.engine.sync();
    const row = server.table('profiles').get(ME)!;
    expect(row.display_name).toBe('Kim echt');
    expect(readLayout(row.settings)).toEqual({ ...STANDARD, tileOrder: ['b', 'a'], phoneOrder: ['notes'] });
  });

  it('Startseite am Handy und Kacheln auf dem iPad sind getrennt: beide Änderungen bleiben, keine überträgt sich', async () => {
    const { pc, phone } = await two();
    await changeLayout(pc.db, ME, () => ({ tileOrder: ['b', 'a'], hiddenTiles: ['c'], tilesToday: true }), at('10:01:00'));
    await changeLayout(phone.db, ME, () => ({ phoneOrder: ['a', 'c', 'b'], phoneHidden: ['a'], phoneMarks: false }), at('10:00:00'));
    await pc.engine.sync();
    await phone.engine.sync();
    await pc.engine.sync();
    const expected = { tileOrder: ['b', 'a'], hiddenTiles: ['c'], tilesToday: true, phoneOrder: ['a', 'c', 'b'], phoneHidden: ['a'], phoneMarks: false, phoneToday: false };
    for (const layout of [await pc.layout(), await phone.layout()]) expect(layout).toMatchObject(expected);
  });
});
