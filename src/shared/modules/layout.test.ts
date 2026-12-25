import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { HomebaseDB } from '@/shared/db/database';
import { foundationTables } from '@/shared/household/tables';
import { personalHouseholdId } from '@/shared/household/ids';
import { ensurePersonalHousehold } from '@/shared/household/bootstrap';
import { createSyncEngine } from '@/shared/sync/engine';
import { FakeServer } from '@/shared/sync/testing/fakeServer';
import { changeLayout, currentBar, currentSide, defaultBar, defaultSide, fullOrder, homeOrder, mergeOrder, nextBar, nextSide, nowKnown, readLayout, SEARCH_TILE, sortBySaved, tileSizeOf, TODAY_TILE, toggleId } from './layout';

const ME = '11111111-1111-4111-8111-111111111111';
const HOME = { tilesToday: false, tileSizes: {}, phoneOrder: [], phoneHidden: [], phoneColumns: 4, phoneMarks: true, phoneToday: false };
const STANDARD = { ...HOME, tileOrder: [], hiddenTiles: [], bar: null, side: null, barKnown: null, sideKnown: null, name: null };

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
    expect(readLayout({ layout: { tileOrder: ['a', 'b', 'a'], hiddenTiles: 7, bar: [] } })).toEqual({
      ...HOME,
      tileOrder: ['a', 'b'],
      hiddenTiles: [],
      bar: [],
      side: null,
      barKnown: null,
      sideKnown: null,
      name: null,
    });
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

describe('nextBar', () => {
  const areas = [
    { id: 'a', nav: 'primary' as const },
    { id: 'b', nav: 'more' as const },
  ];
  it('merkt sich hier nicht angezeigte Bereiche, höchstens vier', () => {
    expect(nextBar(areas, ['x', 'a'], ['b', 'a'])).toEqual(['b', 'a', 'x']);
    expect(nextBar(areas, ['x', 'y', 'z', 'a'], ['b', 'a'])).toEqual(['b', 'a', 'x', 'y']);
  });
  it('herausgenommene Bereiche sind wirklich weg, auch der letzte', () => {
    expect(nextBar(areas, ['a'], [])).toEqual([]);
    expect(nextBar(areas, ['a', 'b'], [])).toEqual([]);
  });
});

describe('defaultBar', () => {
  it('noch nie angepasst: ein hier abgeschalteter Standard-Bereich bleibt für andere Geräte gemerkt', () => {
    const modules = [
      { id: 'tasks', nav: 'primary' as const, order: 20 },
      { id: 'notes', nav: 'more' as const, order: 30 },
      { id: 'shopping', nav: 'primary' as const, order: 10 },
    ];
    expect(defaultBar(modules)).toEqual(['shopping', 'tasks']);
    const here = modules.filter((m) => m.id !== 'tasks');
    expect(nextBar(here, defaultBar(modules), ['shopping', 'notes'])).toEqual(['shopping', 'notes', 'tasks']);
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
  const bars = (change: object) => ({ bar: null, side: null, barKnown: null, sideKnown: null, ...change });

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
  it('Handy: nur auf freie Plätze, sonst nur auf der Startseite', () => {
    expect(currentBar(bars({ bar: ['notes', 'tasks'] }), after)).toEqual(['notes', 'tasks', 'finance', 'recipes']);
    expect(currentBar(bars({ bar: ['notes', 'tasks', 'shopping'] }), after)).toEqual(['notes', 'tasks', 'shopping', 'finance']);
    expect(currentBar(bars({ bar: ['notes', 'tasks', 'shopping', 'pantry'] }), after)).toEqual(['notes', 'tasks', 'shopping', 'pantry']);
    // Wird später ein Platz frei, rückt der neue Bereich nicht ungefragt nach
    expect(currentBar(bars({ bar: ['notes', 'tasks'], barKnown: nowKnown(null, after) }), after)).toEqual(['notes', 'tasks']);
  });
  it('vor dieser Änderung angepasste Handy-Leiste bleibt mit den heutigen Bereichen, wie sie ist', () => {
    expect(currentBar(bars({ bar: ['notes'] }), before)).toEqual(['notes']);
    expect(currentBar(bars({ bar: [] }), before)).toEqual([]);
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
    await expect(changeLayout(db, ME, () => ({ bar: [] }))).rejects.toThrow();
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
  ])('Kacheln am PC, Leiste am Handy: beides bleibt (%s)', async (_name, pcTime, phoneTime) => {
    const { server, pc, phone } = await two();
    await changeLayout(pc.db, ME, () => ({ tileOrder: ['b', 'a'] }), at(pcTime));
    await changeLayout(phone.db, ME, () => ({ bar: ['notes'] }), at(phoneTime));
    await pc.engine.sync();
    expect((await phone.engine.sync()).ok).toBe(true);
    await pc.engine.sync();
    const expected = { ...HOME, tileOrder: ['b', 'a'], hiddenTiles: [], bar: ['notes'], side: null, barKnown: null, sideKnown: null, name: null };
    expect(await phone.layout()).toEqual(expected);
    expect(await pc.layout()).toEqual(expected);
    expect(readLayout(server.table('profiles').get(ME)!.settings)).toEqual(expected);
    expect((await phone.db._outbox.count()) + (await pc.db._outbox.count())).toBe(0);
  });

  it('Seitenleiste am PC und Leiste am Handy: beide bleiben', async () => {
    const { pc, phone } = await two();
    await changeLayout(pc.db, ME, () => ({ side: ['notes', 'tasks'] }), at('10:00:00'));
    await changeLayout(phone.db, ME, () => ({ bar: ['shopping'] }), at('10:01:00'));
    await pc.engine.sync();
    await phone.engine.sync();
    await pc.engine.sync();
    for (const layout of [await pc.layout(), await phone.layout()]) expect(layout).toMatchObject({ bar: ['shopping'], side: ['notes', 'tasks'] });
  });

  it('am PC entfernter neuer Bereich kommt nicht zurück, wenn ein älteres Gerät danach die Leiste ändert', async () => {
    const { pc, phone } = await two();
    await changeLayout(pc.db, ME, () => ({ side: ['notes'], sideKnown: ['notes', 'tasks', 'finance'] }), at('10:00:00'));
    await changeLayout(phone.db, ME, () => ({ side: ['tasks'], sideKnown: ['notes', 'tasks'] }), at('10:01:00'));
    await pc.engine.sync();
    await phone.engine.sync();
    expect(await phone.layout()).toMatchObject({ side: ['tasks'], sideKnown: ['notes', 'tasks', 'finance'] });
  });

  it('der Name für die Begrüßung bleibt, wenn das andere Gerät die Leiste ändert; Leeres gilt als keiner', async () => {
    const { pc, phone } = await two();
    await changeLayout(pc.db, ME, () => ({ name: 'Alex' }), at('10:00:00'));
    await changeLayout(phone.db, ME, () => ({ bar: ['notes'] }), at('10:01:00'));
    await pc.engine.sync();
    await phone.engine.sync();
    await pc.engine.sync();
    expect(await phone.layout()).toMatchObject({ bar: ['notes'], name: 'Alex' });
    expect(await pc.layout()).toMatchObject({ bar: ['notes'], name: 'Alex' });
    expect(readLayout({ layout: { name: '  ' } }).name).toBeNull();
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
    await changeLayout(pc.db, ME, () => ({ bar: ['neu'] }), at('10:01:00'));
    await changeLayout(phone.db, ME, () => ({ bar: ['alt'] }), at('10:00:00'));
    await pc.engine.sync();
    await phone.engine.sync();
    await pc.engine.sync();
    expect((await phone.layout()).bar).toEqual(['neu']);
    expect((await pc.layout()).bar).toEqual(['neu']);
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
    await changeLayout(late.db, ME, () => ({ bar: ['notes'] }), at('11:00:00'));
    server.offline = false;
    await late.engine.sync();
    const row = server.table('profiles').get(ME)!;
    expect(row.display_name).toBe('Kim echt');
    expect(readLayout(row.settings)).toEqual({ ...HOME, tileOrder: ['b', 'a'], hiddenTiles: [], bar: ['notes'], side: null, barKnown: null, sideKnown: null, name: null });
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
