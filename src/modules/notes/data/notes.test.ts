import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { HomebaseDB } from '@/shared/db/database';
import { foundationTables } from '@/shared/household/tables';
import { personalHouseholdId } from '@/shared/household/ids';
import { createSyncEngine } from '@/shared/sync/engine';
import { FakeServer, type EarlyGuard } from '@/shared/sync/testing/fakeServer';
import { TransportError, type SyncRow } from '@/shared/sync/types';
import { cleanContent, cleanTags, deriveTitle, sameText } from './content';
import { defaultVisibility } from './copies';
import { applyFormat, continueList, isTooComplex, plainText, setCheck, withoutTitleLine } from './markdown';
import { loadNote } from '../rich/editor';
import { checkItem, createNote, deleteNote, restoreNote, saveContent, setColor, setPinned, setVisibility } from './repository';
import { noteWriteSchema, notesTables, type NoteRow } from './tables';
import { activeNotes, allTags, preview, searchNotes, tileNotes } from './views';

const ME = '11111111-1111-4111-8111-111111111111';
const OTHER = '33333333-3333-4333-8333-333333333333';
const HOUSEHOLD = '22222222-2222-4222-8222-222222222222';
const tables = [...foundationTables, ...notesTables];
const NOW = new Date(2026, 11, 22, 10, 0);
const later = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);

/** Wie homebase_private.notes_guard in 0018 (läuft vor dem Vergleich der Änderungszeit) */
const notesGuard: EarlyGuard = (old, row, userId) => {
  if (!old) return row.moved_to_private ? { ...row, title: '–', body_md: '', tags: [], pinned: false } : row;
  if (
    old.moved_to_private ||
    (old.visibility === 'household' && row.visibility === 'private') ||
    (row.moved_to_private && old.created_by !== userId)
  ) {
    return { ...old, updated_at: row.updated_at };
  }
  if (row.moved_to_private) {
    return {
      ...old,
      moved_to_private: old.visibility === 'household',
      deleted_at: row.deleted_at,
      updated_at: row.updated_at > old.updated_at ? row.updated_at : old.updated_at,
    };
  }
  return row;
};

const dbs: HomebaseDB[] = [];
let counter = 0;

async function device(server: FakeServer, userId = ME, role = 'member') {
  const db = new HomebaseDB(`notes-${++counter}`, tables);
  db.userId = userId;
  dbs.push(db);
  const engine = createSyncEngine({ db, transport: server.transportFor(userId), tables, getHouseholdIds: () => [HOUSEHOLD] });
  await db.rows('household_members').put({
    id: crypto.randomUUID(),
    household_id: HOUSEHOLD,
    user_id: userId,
    role,
    updated_at: '2026-01-01T00:00:00.000Z',
    deleted_at: null,
  } as SyncRow);
  return { db, engine, ctx: { userId, householdId: HOUSEHOLD } };
}

const newServer = () => new FakeServer({ notes: ['household_id', 'created_by', 'created_at'] }, {}, {}, { notes: notesGuard });
const text = (body_md: string, title = 'Packliste') => ({ title, body_md, tags: [] as string[] });
const live = async (db: HomebaseDB) => activeNotes((await db.rows('notes').toArray()) as NoteRow[]);
const get = async (db: HomebaseDB, id: string) => (await db.rows('notes').get(id)) as NoteRow;

/** Gemeinsame Notiz, die beide Geräte kennen */
async function sharedNote(body = 'Anfang') {
  const server = newServer();
  const a = await device(server);
  const b = await device(server, OTHER);
  const note = await createNote(a.db, a.ctx, { ...text(body), visibility: 'household' }, NOW);
  await a.engine.sync();
  await b.engine.sync();
  return { server, a, b, id: note.id };
}

afterEach(async () => {
  for (const db of dbs.splice(0)) {
    db.close();
    await db.delete();
  }
});

describe('Notizen: gleichzeitig geändert', () => {
  it('eigene Fassung ist älter: Die neuere gilt, meine bleibt als private Notiz', async () => {
    const { a, b, id } = await sharedNote();
    await saveContent(a.db, a.ctx, id, text('von A'), text('Anfang'), later(1));
    await saveContent(b.db, b.ctx, id, text('von B'), text('Anfang'), later(2));
    await b.engine.sync();
    await a.engine.sync();
    expect((await get(a.db, id)).body_md).toBe('von B');
    const copies = (await live(a.db)).filter((n) => n.id !== id);
    expect(copies).toHaveLength(1);
    expect(copies[0]).toMatchObject({ body_md: 'von A', visibility: 'private', created_by: ME, title: 'Packliste (andere Fassung)' });
    // Weitere Läufe vermehren nichts
    await a.engine.sync();
    await a.engine.sync();
    expect(await live(a.db)).toHaveLength(2);
    expect(await a.db._outbox.count()).toBe(0);
  });

  it('eigene Offline-Fassung ist neuer und überschreibt eine ungesehene: Die andere bleibt erhalten', async () => {
    const { a, b, id } = await sharedNote();
    await saveContent(b.db, b.ctx, id, text('von B'), text('Anfang'), later(1));
    await b.engine.sync();
    await saveContent(a.db, a.ctx, id, text('von A'), text('Anfang'), later(2));
    await a.engine.sync();
    const rows = await live(a.db);
    expect(rows.map((n) => n.body_md).sort()).toEqual(['von A', 'von B']);
    expect(rows.find((n) => n.id !== id)).toMatchObject({ body_md: 'von B', visibility: 'private' });
    await a.engine.sync();
    expect(await live(a.db)).toHaveLength(2);
    await b.engine.sync();
    expect((await get(b.db, id)).body_md).toBe('von A');
  });

  it('Farbe: die neuere gilt ohne „andere Fassung“, eine Kopie behält ihre', async () => {
    const { a, b, id } = await sharedNote();
    await setColor(a.db, a.ctx, id, 'rot', later(1));
    await setColor(b.db, b.ctx, id, '#123abc', later(2));
    await b.engine.sync();
    await a.engine.sync();
    expect((await get(a.db, id)).color).toBe('#123abc');
    expect(await live(a.db)).toHaveLength(1);
    // Privat stellen und wieder auseinanderlaufen: Die Farbe geht mit
    await saveContent(a.db, a.ctx, id, text('von A'), text('Anfang'), later(3));
    await saveContent(b.db, b.ctx, id, text('von B'), text('Anfang'), later(4));
    await b.engine.sync();
    await a.engine.sync();
    expect((await live(a.db)).find((n) => n.id !== id)).toMatchObject({ body_md: 'von A', color: '#123abc' });
    const moved = await setVisibility(a.db, a.ctx, id, 'private', text('von B'), later(5));
    expect(moved).toMatchObject({ visibility: 'private', color: '#123abc' });
    await expect(setColor(a.db, a.ctx, moved.id, 'grau')).rejects.toThrow();
  });

  it('eine Zeile von vor der Farbe leert die Farbe der anderen nie', async () => {
    const { server, a, b, id } = await sharedNote();
    // So liegt sie auf einem Gerät, das vor dem Update zuletzt geladen hat
    const { color: _color, ...old } = await get(a.db, id);
    await a.db.rows('notes').put(old as unknown as SyncRow);
    await setColor(b.db, b.ctx, id, 'blau', later(1));
    await b.engine.sync();
    await saveContent(a.db, a.ctx, id, text('mehr'), text('Anfang'), later(2));
    await a.engine.sync();
    expect(server.table('notes').get(id)).toMatchObject({ body_md: 'mehr', color: 'blau' });
    // Eine bewusst entfernte Farbe bleibt entfernt
    await b.engine.sync();
    await setColor(b.db, b.ctx, id, null, later(3));
    await b.engine.sync();
    expect(server.table('notes').get(id)?.color).toBeNull();
  });

  it('nacheinander weiterschreiben ist kein Zusammenstoß, auch nicht auf demselben Gerät', async () => {
    const { a, b, id } = await sharedNote();
    await saveContent(a.db, a.ctx, id, text('eins'), text('Anfang'), later(1));
    await a.engine.sync();
    await saveContent(a.db, a.ctx, id, text('eins zwei'), text('eins'), later(2));
    await a.engine.sync();
    await b.engine.sync();
    await saveContent(b.db, b.ctx, id, text('drei'), text('eins zwei'), later(3));
    await b.engine.sync();
    await a.engine.sync();
    expect(await live(a.db)).toHaveLength(1);
    expect(await live(b.db)).toHaveLength(1);
  });

  it('nur Häkchen oder Anheften gleichzeitig: keine zweite Fassung, die neuere zählt', async () => {
    const { a, b, id } = await sharedNote('- [ ] Zelt\n- [ ] Lampe');
    const shown = '- [ ] Zelt\n- [ ] Lampe';
    await checkItem(a.db, a.ctx, id, { shown, offset: 0, checked: true }, later(1));
    await checkItem(b.db, b.ctx, id, { shown, offset: shown.indexOf('- [ ] Lampe'), checked: true }, later(2));
    await b.engine.sync();
    await a.engine.sync();
    expect(await live(a.db)).toHaveLength(1);
    expect((await get(a.db, id)).body_md).toBe('- [ ] Zelt\n- [x] Lampe');
  });

  it('beide schreiben laufend weiter: Eine unberührte Kopie wird fortgeschrieben statt vermehrt', async () => {
    const { a, b, id } = await sharedNote();
    await saveContent(b.db, b.ctx, id, text('B1'), text('Anfang'), later(5));
    await saveContent(a.db, a.ctx, id, text('Hallo'), text('Anfang'), later(1));
    await b.engine.sync();
    await a.engine.sync();
    await saveContent(b.db, b.ctx, id, text('B1 B2'), text('B1'), later(15));
    await saveContent(a.db, a.ctx, id, text('Hallo Welt'), text('B1'), later(10));
    await b.engine.sync();
    await a.engine.sync();
    const copies = (await live(a.db)).filter((n) => n.id !== id);
    expect(copies.map((n) => n.body_md)).toEqual(['Hallo Welt']);
  });

  it('PFLICHT: woanders freigegeben, hier offline als private weitergeschrieben: Der Text geht nicht verloren', async () => {
    const server = newServer();
    const [pc, phone] = [await device(server), await device(server)];
    const { id } = await createNote(pc.db, pc.ctx, { ...text('Anfang'), visibility: 'private' }, NOW);
    await pc.engine.sync();
    await phone.engine.sync();
    await setVisibility(pc.db, pc.ctx, id, 'household', text('Anfang'), later(1));
    await pc.engine.sync();
    await saveContent(phone.db, phone.ctx, id, text('Wichtiger neuer Text'), text('Anfang'), later(5));
    await phone.engine.sync();
    await phone.engine.sync();
    expect(await get(phone.db, id)).toMatchObject({ body_md: 'Anfang', visibility: 'household' });
    expect((await live(phone.db)).find((n) => n.id !== id)).toMatchObject({ body_md: 'Wichtiger neuer Text', visibility: 'private' });
    expect(await live(phone.db)).toHaveLength(2);
    expect(await phone.db._outbox.count()).toBe(0);
  });

  it('verlorene Antwort nach dem Upload, dann weitergeschrieben: keine falsche „andere Fassung“', async () => {
    const server = newServer();
    const { db, ctx } = await device(server);
    const real = server.transportFor(ME);
    let loseAnswer = false;
    const transport = {
      ...real,
      upsert: async (...args: Parameters<typeof real.upsert>) => {
        const answer = await real.upsert(...args);
        if (loseAnswer) throw new TransportError('offline', 'Failed to fetch');
        return answer;
      },
    };
    const engine = createSyncEngine({ db, transport, tables, getHouseholdIds: () => [HOUSEHOLD] });
    const { id } = await createNote(db, ctx, { ...text('eins'), visibility: 'private' }, NOW);
    await engine.sync();
    loseAnswer = true;
    await saveContent(db, ctx, id, text('zwei'), text('eins'), later(1));
    await engine.sync();
    await saveContent(db, ctx, id, text('drei'), text('zwei'), later(2));
    await engine.sync({ manual: true });
    await saveContent(db, ctx, id, text('vier'), text('drei'), later(3));
    loseAnswer = false;
    await engine.sync({ manual: true });
    expect((await live(db)).map((n) => n.body_md)).toEqual(['vier']);
    expect(server.table('notes').get(id)?.body_md).toBe('vier');
  });

  it('zwei schreiben lange gleichzeitig weiter: höchstens je eine Kopie pro Seite', async () => {
    const { a, b, id } = await sharedNote();
    let [mine, theirs, mineBase, theirsBase] = ['Anfang', 'Anfang', 'Anfang', 'Anfang'];
    let minute = 1;
    for (let i = 1; i <= 8; i++) {
      mine = i % 2 ? `${mine}\nZeile ${i} von Aaa` : `${mine} ok`;
      await saveContent(a.db, a.ctx, id, text(mine), text(mineBase), later(minute++));
      mineBase = mine;
      theirs = i % 2 ? `${theirs}\nZeile ${i} von Bbb` : `${theirs} ok`;
      await saveContent(b.db, b.ctx, id, text(theirs), text(theirsBase), later(minute++));
      theirsBase = theirs;
      await b.engine.sync();
      await a.engine.sync(); // As wartende, ältere Fassung verliert
      mine += '.';
      await saveContent(a.db, a.ctx, id, text(mine), text(mineBase), later(minute++));
      mineBase = mine;
      await a.engine.sync();
      await b.engine.sync();
    }
    const copies = async (db: HomebaseDB, user: string) => (await live(db)).filter((n) => n.id !== id && n.created_by === user);
    expect((await copies(a.db, ME)).length).toBeLessThanOrEqual(2);
    expect((await copies(b.db, OTHER)).length).toBeLessThanOrEqual(2);
  });

  it('PFLICHT: ähnliche Zeilen und andere Zahlen sind kein Weiterschreiben, die ältere Kopie bleibt', async () => {
    const { a, b, id } = await sharedNote('Zimmer 1 streichen');
    // A verliert zweimal gegen B, beim zweiten Mal ohne die eigene Zeile
    await saveContent(a.db, a.ctx, id, text('Zimmer 1 streichen\nZimmer 2 streichen'), text('Zimmer 1 streichen'), later(1));
    await saveContent(b.db, b.ctx, id, text('Zimmer 1 streichen\nFarbe'), text('Zimmer 1 streichen'), later(2));
    await b.engine.sync();
    await a.engine.sync();
    await saveContent(a.db, a.ctx, id, text('Zimmer 1 streichen\nFarbe\nPinsel'), text('Zimmer 1 streichen\nFarbe'), later(3));
    await saveContent(b.db, b.ctx, id, text('Zimmer 1 streichen\nFarbe\nRolle'), text('Zimmer 1 streichen\nFarbe'), later(4));
    await b.engine.sync();
    await a.engine.sync();
    const all = (await live(a.db)).map((n) => n.body_md).join('\n');
    for (const part of ['Zimmer 2', 'Pinsel', 'Rolle']) expect(all).toContain(part);

    // Fremde Fassungen: 19:15 darf nicht durch 20:30 ersetzt werden
    const base = (await get(a.db, id)).body_md;
    let mine = base;
    for (const [i, time] of ['19:15', '20:30'].entries()) {
      const theirs = `Treffen ${time} Uhr Bahnhof`;
      const before = (await get(b.db, id)).body_md;
      await saveContent(b.db, b.ctx, id, text(theirs), text(before), later(10 + i * 4));
      await b.engine.sync();
      await saveContent(a.db, a.ctx, id, text((mine += '\nweiter')), text((await get(a.db, id)).body_md), later(12 + i * 4));
      await a.engine.sync();
      await b.engine.sync();
    }
    const after = (await live(a.db)).map((n) => n.body_md).join('\n');
    for (const part of ['19:15', '20:30', 'Zimmer 2']) expect(after).toContain(part);
  });

  it.each([
    ['nur Titel', { title: 'Arzt Dienstag', body_md: '' }, { title: 'Termin', body_md: '' }, { title: 'Werkstatt', body_md: '' }, 'Arzt Dienstag'],
    ['ähnliches Wort', text('Treffen Montag'), text('Treffen Sonntag'), text('Treffen Sonntag\nKuchen'), 'Montag'],
    ['Wortanfang', text('- Ei'), text('- Eis'), text('- Eis\n- Obst'), '- Ei\n'],
    ['Wort fehlt', text('Brot, Milch, Ei, Kaese kaufen'), text('Brot, Milch, Kaese kaufen'), text('Brot, Milch, Kaese kaufen\nObst'), 'Ei,'],
  ])('PFLICHT: zweimal verloren (%s): Die erste Fassung bleibt erhalten', async (_name, first, theirs, second, kept) => {
    const { a, b, id } = await sharedNote();
    const full = (c: { title: string; body_md: string }) => ({ ...c, tags: [] as string[] });
    await saveContent(a.db, a.ctx, id, full(first), text('Anfang'), later(1));
    await saveContent(b.db, b.ctx, id, full(theirs), text('Anfang'), later(2));
    await b.engine.sync();
    await a.engine.sync();
    await saveContent(a.db, a.ctx, id, full(second), full(theirs), later(3));
    await saveContent(b.db, b.ctx, id, full({ ...theirs, body_md: `${theirs.body_md}\nEnde` }), full(theirs), later(4));
    await b.engine.sync();
    await a.engine.sync();
    const all = (await live(a.db)).map((n) => `${n.title}\n${n.body_md}\n`).join('');
    expect(all).toContain(kept);
    expect(all).toContain(second.body_md.split('\n')[1] ?? second.title);
  });

  it('nur abgehakt, während die Notiz woanders gelöscht wird: keine Kopie', async () => {
    const { a, b, id } = await sharedNote('- [ ] Zelt');
    await checkItem(a.db, a.ctx, id, { shown: '- [ ] Zelt', offset: 0, checked: true }, later(1));
    await deleteNote(b.db, b.ctx, id, later(2));
    await b.engine.sync();
    await a.engine.sync();
    expect(await live(a.db)).toHaveLength(0);
  });

  it('gelöscht, während jemand schreibt: Der Text geht nicht verloren', async () => {
    const { a, b, id } = await sharedNote();
    await deleteNote(b.db, b.ctx, id, later(1));
    await b.engine.sync();
    await a.engine.sync();
    const { note, moved } = await saveContent(a.db, a.ctx, id, text('mein langer Text'), text('Anfang'), later(2));
    expect(moved).toBe(true);
    expect(note.id).not.toBe(id);
    expect(note).toMatchObject({ body_md: 'mein langer Text', visibility: 'private' });
    expect((await get(a.db, id)).deleted_at).not.toBeNull();
  });

  it('im Editor überholt: Speichern behält die Fassung der anderen', async () => {
    const { a, b, id } = await sharedNote();
    await saveContent(b.db, b.ctx, id, text('von B'), text('Anfang'), later(1));
    await b.engine.sync();
    await a.engine.sync();
    // A tippt noch auf dem alten Stand
    await saveContent(a.db, a.ctx, id, text('von A'), text('Anfang'), later(2));
    expect((await live(a.db)).map((n) => n.body_md).sort()).toEqual(['von A', 'von B']);
  });
});

describe('Notizen: privat und gemeinsam', () => {
  it('gemeinsam → privat: alte Zeile endgültig weg, neuer Text steht nur in der Kopie', async () => {
    const { a, b, id } = await sharedNote('alt');
    const copy = await setVisibility(a.db, a.ctx, id, 'private', text('geheim'), later(1));
    expect(copy.id).not.toBe(id);
    await a.engine.sync();
    await b.engine.sync();
    // (der nachgebaute Server kennt keine Leserechte, deshalb nur die gemeinsame Zeile; Rechte prüft rechte.sql)
    expect((await live(b.db)).filter((n) => n.id === id)).toHaveLength(0);
    expect(JSON.stringify((await b.db.rows('notes').toArray()).filter((n) => n.id === id))).not.toContain('geheim');
    await restoreNote(a.db, id);
    expect((await get(a.db, id)).deleted_at).not.toBeNull();
  });

  it('PFLICHT: wartende Markierung überlebt den Download, auch gegen eine neuere Änderung der anderen', async () => {
    const { a, b, id } = await sharedNote('alt');
    await setVisibility(a.db, a.ctx, id, 'private', text('geheim'), later(1));
    await saveContent(b.db, b.ctx, id, text('B schreibt weiter'), text('alt'), later(5));
    await b.engine.sync();
    await a.engine.sync();
    await b.engine.sync();
    expect(await get(a.db, id)).toMatchObject({ moved_to_private: true });
    expect((await get(b.db, id)).deleted_at).not.toBeNull();
    // A bekommt keine Kopie von Bs Text: Das Entfernen war gewollt
    expect((await live(a.db)).map((n) => n.body_md)).toEqual(['geheim']);
  });

  it('wer sie nicht angelegt hat, kann sie nicht privat stellen', async () => {
    const { b, id } = await sharedNote();
    await expect(setVisibility(b.db, b.ctx, id, 'private', text('x'))).rejects.toMatchObject({ textKey: 'notes.field.notCreator' });
    expect((await get(b.db, id)).deleted_at).toBeNull();
  });

  it('privat → für alle behält die ID; im persönlichen Haushalt ist die Vorgabe „household“', async () => {
    const { db, ctx } = await device(newServer());
    const note = await createNote(db, ctx, { ...text('x'), visibility: defaultVisibility(ME, HOUSEHOLD) }, NOW);
    expect(note.visibility).toBe('private');
    expect(await setVisibility(db, ctx, note.id, 'household', text('y'), later(1))).toMatchObject({ id: note.id, visibility: 'household', body_md: 'y' });
    expect(defaultVisibility(ME, personalHouseholdId(ME))).toBe('household');
  });

  it('Gäste schreiben nichts und bekommen auch keine Kopie', async () => {
    const { db, ctx } = await device(newServer(), ME, 'guest');
    await expect(createNote(db, ctx, { ...text('x'), visibility: 'private' })).rejects.toMatchObject({ textKey: 'guest.readOnly' });
    expect(await db.rows('notes').count()).toBe(0);
  });

  it('Anheften, löschen und zurückholen', async () => {
    const { db, ctx } = await device(newServer());
    const note = await createNote(db, ctx, { ...text('x'), visibility: 'private' }, NOW);
    await setPinned(db, ctx, note.id, true, later(1));
    await deleteNote(db, ctx, note.id, later(2));
    await expect(setPinned(db, ctx, note.id, false)).rejects.toMatchObject({ textKey: 'notes.error.gone' });
    await restoreNote(db, note.id, later(3));
    expect(await get(db, note.id)).toMatchObject({ pinned: true, deleted_at: null });
  });

  it('das lokale Schema lehnt dasselbe ab wie die Datenbank', () => {
    const ok = { ...text('x'), pinned: false, visibility: 'household', moved_to_private: false, deleted_at: null };
    expect(noteWriteSchema.safeParse(ok).success).toBe(true);
    for (const bad of [
      { title: '' },
      { title: 'x'.repeat(201) },
      { body_md: 'x'.repeat(50_001) },
      { tags: Array.from({ length: 11 }, (_, i) => `t${i}`) },
      { tags: ['x'.repeat(31)] },
      { moved_to_private: true },
      { moved_to_private: true, visibility: 'private', deleted_at: 'jetzt' },
    ]) {
      expect(noteWriteSchema.safeParse({ ...ok, ...bad }).success).toBe(false);
    }
    expect(noteWriteSchema.safeParse({ ...ok, title: '😀'.repeat(200) }).success).toBe(true);
  });
});

describe('Notizen: Inhalt', () => {
  it('Titel aus der ersten Zeile, Stichwörter wie auf dem Server, nichts Unspeicherbares', () => {
    expect(deriveTitle('\n## **WLAN** zu Hause\nPasswort')).toBe('WLAN zu Hause');
    expect(deriveTitle('  ')).toBe('Ohne Titel');
    expect([...deriveTitle('x'.repeat(100))]).toHaveLength(60);
    expect(cleanTags([' #Technik ', 'technik', '', 'Garten  Haus'])).toEqual(['Technik', 'Garten Haus']);
    const clean = cleanContent({ title: 'a\u0000b', body_md: 'x\r\ny\uD83D', tags: [] });
    expect(clean).toEqual({ title: 'ab', body_md: 'x\ny', tags: [] });
    expect([...cleanContent({ title: '', body_md: '😀'.repeat(50_010), tags: [] }).body_md]).toHaveLength(50_000);
    expect(sameText(text('- [x] a'), text('- [ ] a'))).toBe(true);
    expect(sameText(text('- [x] a'), text('- [ ] b'))).toBe(false);
  });

  it('Häkchen: richtige Zeile, auch wenn darüber inzwischen etwas dazukam', () => {
    const shown = 'Liste\n- [ ] Ei\n- [ ] Ei\n  - [x] Mehl';
    const second = shown.lastIndexOf('- [ ] Ei');
    expect(setCheck(shown, shown, second, true)).toBe('Liste\n- [ ] Ei\n- [x] Ei\n  - [x] Mehl');
    expect(setCheck(`Neu\n${shown}`, shown, second, true)).toBe('Neu\nListe\n- [ ] Ei\n- [x] Ei\n  - [x] Mehl');
    expect(setCheck('Liste', shown, second, true)).toBeNull();
    expect(setCheck(shown, shown, shown.indexOf('- [x]'), false)).toContain('  - [ ] Mehl');
  });

  it('Gestalten: Knöpfe schalten an und wieder aus', () => {
    const on = applyFormat({ text: 'a\nb', start: 0, end: 3 }, 'check');
    expect(on.text).toBe('- [ ] a\n- [ ] b');
    expect(applyFormat({ ...on, start: 0, end: on.text.length }, 'check').text).toBe('a\nb');
    expect(applyFormat({ text: '- a', start: 3, end: 3 }, 'check')).toEqual({ text: '- [ ] a', start: 7, end: 7 });
    expect(applyFormat({ text: 'Titel', start: 2, end: 2 }, 'heading').text).toBe('## Titel');
    const bold = applyFormat({ text: 'ein Wort ', start: 4, end: 9 }, 'bold');
    expect(bold).toEqual({ text: 'ein **Wort** ', start: 6, end: 10 });
    expect(applyFormat(bold, 'bold').text).toBe('ein Wort ');
    expect(applyFormat({ text: '\nfoo', start: 0, end: 0 }, 'heading').text).toBe('## \nfoo');
    expect(applyFormat({ text: '', start: 0, end: 0 }, 'list')).toEqual({ text: '- ', start: 2, end: 2 });
  });

  it('beim Lesen steht der Titel nicht doppelt, die Häkchen treffen trotzdem', () => {
    const body = '## Reise\n- [ ] Zelt';
    const shown = withoutTitleLine('Reise', body);
    expect(shown).toBe('        \n- [ ] Zelt');
    expect(setCheck(body, body, shown.indexOf('- ['), true)).toBe('## Reise\n- [x] Zelt');
    expect(withoutTitleLine('Titel', 'Titel\n====\nText')).toContain('Titel');
    expect(withoutTitleLine('Anders', body)).toBe(body);
    expect(withoutTitleLine('Zelt', '- [ ] Zelt')).toBe('- [ ] Zelt');
    for (const link of ['https://beispiel.de/x', '[Karte](https://beispiel.de/x)', 'Karte: www.beispiel.de']) expect(withoutTitleLine(deriveTitle(link), link)).toBe(link);
  });

  it('Eingabetaste führt Listen weiter und beendet sie im leeren Punkt', () => {
    expect(continueList('- [x] a\n', 8)).toEqual({ text: '- [x] a\n- [ ] ', start: 14, end: 14 });
    expect(continueList('2. a\n', 5)?.text).toBe('2. a\n3. ');
    expect(continueList('- a\n- \n', 7)).toEqual({ text: '- a\n\n', start: 5, end: 5 });
    expect(continueList('Text\n', 5)).toBeNull();
  });

  it('Übersicht: Suche, Stichwörter, Vorschau, Kachel', async () => {
    const { db, ctx } = await device(newServer());
    const make = (title: string, body_md: string, tags: string[], pinned: boolean, m: number) =>
      createNote(db, ctx, { title, body_md, tags, pinned, visibility: 'private' }, later(m));
    await make('WLAN', '**Passwort** im Flur', ['Technik'], false, 1);
    await make('Urlaub', '- [ ] Zelt', ['technik', 'Reise'], true, 2);
    const notes = await live(db);
    expect(notes.map((n) => n.title)).toEqual(['Urlaub', 'WLAN']);
    expect(allTags(notes)).toEqual(['Reise', 'technik']);
    expect(searchNotes(notes, 'passwort flur').map((n) => n.title)).toEqual(['WLAN']);
    expect(searchNotes(notes, '#reise').map((n) => n.title)).toEqual(['Urlaub']);
    expect(preview(notes[1]!)).toBe('Passwort im Flur');
    expect(plainText('# A\n\n- [x] [Link](https://x.de)\n```\ncode_mit_strich\n```')).toBe('A\nLink\ncode_mit_strich');
    expect(plainText('![A](b) [c] [d](e) und [f](g')).toBe('A [c] d und [f](g');
    expect(plainText('| A | B |\n| --- | :-: |\n---\n-- kein Strich')).toBe('A, B\n-- kein Strich');
    // Auch sehr lange Zeilen gehen schnell
    const start = performance.now();
    for (const long of [' '.repeat(50_000), `${'-'.repeat(50_000)}x`, '['.repeat(50_000)]) withoutTitleLine('A', `${plainText(long)}\n${long}`);
    expect(performance.now() - start).toBeLessThan(500);
    expect(tileNotes(notes)).toMatchObject([{ title: 'Urlaub' }]);
    // Ohne Änderung wird nichts geschrieben
    const before = await get(db, notes[0]!.id);
    await saveContent(db, ctx, before.id, before, before, later(9));
    expect((await get(db, before.id)).updated_at).toBe(before.updated_at);
  });
});

it('Freigeben ohne Textänderung lässt den Text Zeichen für Zeichen stehen', async () => {
  const db = new HomebaseDB(`share-${crypto.randomUUID()}`, tables);
  const ctx = { userId: ME, householdId: HOUSEHOLD };
  const { id } = await createNote(db, ctx, { title: 'T', body_md: 'x', tags: [], visibility: 'private' }, NOW);
  await db.rows('notes').update(id, { body_md: 'a\r\nb' });
  const shared = await setVisibility(db, ctx, id, 'household', { title: 'T', body_md: 'a\r\nb', tags: [] }, later(1));
  expect([shared.visibility, shared.body_md]).toEqual(['household', 'a\r\nb']);
  await db.delete();
});

describe('Extrem Verschachteltes und Riesiges', () => {
  it('wird erkannt, bevor es gelesen wird, und öffnet im einfachen Textfeld', () => {
    for (const piece of ['>', '- ', '1. ', '*a ', '**a ', '_a ', '~a ', '*a\n', '> *a\n', '*a_ ', '[', '*[', '<u>', '[^a]: ']) {
      const text = piece.repeat(Math.floor(49_000 / piece.length));
      expect(isTooComplex(text), piece).toBe(true);
      expect(loadNote(text), piece).toBeNull();
    }
  });

  it('auch über viele eingerückte Zeilen verteilt', () => {
    const text = Array.from({ length: 300 }, (_, i) => `${' '.repeat(i)}- a`).join('\n');
    expect(isTooComplex(text)).toBe(true);
    expect(loadNote(text)).toBeNull();
  });

  it('auch wenn es erst am Ende wieder zugeht, bei riesigen Tabellen und Tausenden Zeilen am Stück', () => {
    const wide = (columns: number, rows: number) => ['|a'.repeat(columns), '|-'.repeat(columns), ...Array<string>(rows).fill('a')].join('|\n');
    for (const text of [
      '*a\n    - '.repeat(3000) + 'a* '.repeat(3000),
      '*a\n+ \n'.repeat(3000) + 'a* '.repeat(3000),
      '<u>a\n    - '.repeat(1000) + 'b</u>'.repeat(1000),
      ']'.repeat(20_000),
      '*_a '.repeat(1500) + 'a_* '.repeat(1500),
      '~_a '.repeat(1500) + 'a_~ '.repeat(1500),
      ...['😀', '\u200d', '\u0301'].map((x) => `(*${x}`.repeat(1500) + `${x}*)`.repeat(1500)),
      wide(500, 2000),
      `${wide(100, 100)}\n\n`.repeat(3),
      '> a\n' + 'a\n'.repeat(20_000),
      '> a\r\n' + 'a\r\n'.repeat(15_000),
      '> a\r' + 'a\r'.repeat(20_000),
    ]) {
      expect(isTooComplex(text), text.slice(0, 20)).toBe(true);
      expect(loadNote(text), text.slice(0, 20)).toBeNull();
    }
  });

  it('Gewöhnliche lange Notizen sind nie betroffen', () => {
    const lines = [
      '**Hinweis**: das ist *wichtig*, (**sehr**) und „**so**“.',
      '- [ ] ~5 € für **Milch**',
      '1. __eins__ und _zwei_',
      '> Zitat mit [Link](https://example.com) und <u>Strich</u>',
      '| **a** | *b* | 3 * 4 |',
      'Name: ____________________________________________________________________________________________________________________',
      '***',
      '~~weg~~, snake_case_name und 2*3*4',
    ];
    lines.push('1. ~5 € Posten', '~200 g Mehl', '* Punkt', 'char *a;', '| Milch | ~2 € |', 'Preis 5 € *inkl. MwSt.', '😀 *super* 😀 ***_wichtig_***');
    for (const line of lines) expect(isTooComplex(`${line}\n`.repeat(600)), line).toBe(false);
    expect(isTooComplex(lines.join('\n').repeat(60))).toBe(false);
  });
});
