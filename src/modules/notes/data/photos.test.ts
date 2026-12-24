import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { HomebaseDB } from '@/shared/db/database';
import { createFileSync } from '@/shared/files/fileSync';
import type { FileTransport, PreparedImage } from '@/shared/files/types';
import { foundationTables } from '@/shared/household/tables';
import { TransportError, type SyncRow } from '@/shared/sync/types';
import { cleanContent, deriveTitle, sameText } from './content';
import { keepCopy, onNoteCollision } from './copies';
import { plainText, withoutTitleLine } from './markdown';
import { loadPhotos, storePhoto } from './photos';
import { photoFromAddress, photoHome, photoLine, photoPaths, withoutPhotos } from './photoText';
import { createNote, deleteNote, restoreNote, saveContent, setVisibility } from './repository';
import { NOTE_BODY_MAX, notesTables, type NoteRow } from './tables';
import { preview, searchNotes } from './views';

const ME = '11111111-1111-4111-8111-111111111111';
const HOUSEHOLD = '22222222-2222-4222-8222-222222222222';
const PHOTO = '44444444-4444-4444-8444-444444444444.webp';
const ctx = { userId: ME, householdId: HOUSEHOLD };
const tables = [...foundationTables, ...notesTables];
// Echte Uhr: onNoteCollision merkt das Löschen selbst mit der aktuellen Zeit vor
const START = Date.now();
const image: PreparedImage = { data: new Uint8Array([1, 2, 3]).buffer, type: 'image/webp', ext: 'webp' };
const text = (body_md: string, title = 'Regal') => ({ title, body_md, tags: [] as string[] });

const dbs: HomebaseDB[] = [];
let counter = 0;
function setup() {
  const db = new HomebaseDB(`photos-${++counter}`, tables);
  db.userId = ME;
  dbs.push(db);
  const server = new Map<string, ArrayBuffer>();
  const log: string[] = [];
  const transport: FileTransport = {
    upload: async (path, data) => void (log.push(`+${path}`), server.set(path, data)),
    download: async (path) => {
      const data = server.get(path);
      if (!data) throw new TransportError('permanent', 'fehlt');
      return { data, type: 'image/webp' };
    },
    remove: async (path) => void (log.push(`-${path}`), server.delete(path)),
  };
  let clock = START;
  const files = createFileSync({ db, transport, imageTables: [], textColumns: { notes: 'body_md' }, now: () => clock, isOnline: () => true });
  return {
    db,
    server,
    transport,
    log,
    files,
    now: () => new Date(clock),
    /** wie im echten Lauf: Die Notizen sind vor dem Löschen übertragen */
    async run(days = 0) {
      clock += days * 24 * 60 * 60 * 1000;
      await files.run({ deletes: false });
      await db._outbox.clear();
      await files.run({ uploads: false });
    },
  };
}
const place = (visibility: 'private' | 'household') => ({ ...ctx, visibility });
const row = async (db: HomebaseDB, id: string) => (await db.rows('notes').get(id)) as NoteRow;

afterEach(async () => {
  for (const db of dbs.splice(0)) {
    db.close();
    await db.delete();
  }
});

describe('Fotos im Text', () => {
  const shared = `${HOUSEHOLD}/notizen/${PHOTO}`;
  const own = `${HOUSEHOLD}/privat/${ME}/${PHOTO}`;

  it('nur Pfade der App gelten als Foto', () => {
    expect(photoFromAddress(`datei:${shared}`)).toBe(shared);
    expect(photoFromAddress(`datei:${own}`)).toBe(own);
    for (const wrong of ['https://x.de/a.webp', shared, `datei:${HOUSEHOLD}/einkauf/${PHOTO}`, `datei:${shared}?x`, `datei:../${shared}`, `datei:${shared}\n`, undefined]) {
      expect(photoFromAddress(wrong)).toBeNull();
    }
    expect(photoHome(shared, place('private'))).toBe(own);
    expect(photoHome(own, place('household'))).toBe(shared);
  });

  it('Übersicht, Titel und Suche zeigen keine Pfade', () => {
    const body = `${photoLine(shared, 'Foto')}\nMaße\n${photoLine(own, 'Foto')}`;
    expect(photoPaths(body)).toEqual([shared, own]);
    expect(plainText(body)).toBe('Maße');
    expect(withoutPhotos(body)).toBe('Maße');
    expect(deriveTitle(photoLine(shared, 'Foto'))).toBe('Foto');
    expect(cleanContent(text(photoLine(shared, 'Foto'), '')).title).toBe('Foto');
    const note = { title: 'x', body_md: `${Array(8).fill(photoLine(shared, 'Foto')).join('\n')}\nEnde`, tags: [] as string[] } as unknown as NoteRow;
    expect(preview(note)).toBe('Ende');
    expect(searchNotes([note], 'webp')).toEqual([]);
    expect(searchNotes([note], 'ende')).toHaveLength(1);
    expect(withoutTitleLine('Foto', photoLine(shared, 'Foto'))).toBe(photoLine(shared, 'Foto'));
    expect(sameText(text(photoLine(shared, 'Foto')), text(photoLine(own, 'Foto')))).toBe(true);
  });
});

describe('Fotos ablegen, umstellen, löschen', () => {
  it('neues Foto wird hochgeladen; ohne Notiz verschwindet es nach 7 Tagen', async () => {
    const { db, server, run, now } = setup();
    const used = await storePhoto(db, place('private'), image, now());
    const unused = await storePhoto(db, place('private'), image, now());
    expect(used).toMatch(new RegExp(`^${HOUSEHOLD}/privat/${ME}/`));
    await createNote(db, ctx, { ...text(photoLine(used, 'Foto')), visibility: 'private' }, now());
    await run();
    expect(server.size).toBe(2);
    await run(8);
    expect([...server.keys()]).toEqual([used]);
    expect(await db._files.get(unused)).toBeUndefined();
  });

  it('entferntes Foto: erst nach 7 Tagen weg, bei Rückgängig bleibt es', async () => {
    const { db, server, run, now } = setup();
    const path = await storePhoto(db, place('household'), image, now());
    const withPhoto = text(`a\n${photoLine(path, 'Foto')}`);
    const note = await createNote(db, ctx, { ...withPhoto, visibility: 'household' }, now());
    await run();
    await saveContent(db, ctx, note.id, text('a'), withPhoto, now());
    await run(3);
    expect(server.has(path)).toBe(true);
    await saveContent(db, ctx, note.id, withPhoto, text('a'), now());
    await run(8);
    expect(server.has(path)).toBe(true);
    await deleteNote(db, ctx, note.id, now());
    await restoreNote(db, note.id, now());
    await run(8);
    expect(server.has(path)).toBe(true);
    await deleteNote(db, ctx, note.id, now());
    await run(8);
    expect(server.has(path)).toBe(false);
  });

  it('steht das Foto noch in einer anderen Notiz, bleibt es', async () => {
    const { db, server, run, now } = setup();
    const path = await storePhoto(db, place('household'), image, now());
    const first = await createNote(db, ctx, { ...text(photoLine(path, 'Foto')), visibility: 'household' }, now());
    await createNote(db, ctx, { ...text(`Kopie\n${photoLine(path, 'Foto')}`), visibility: 'household' }, now());
    await run();
    await deleteNote(db, ctx, first.id, now());
    await run(8);
    expect(server.has(path)).toBe(true);
  });

  it('privat → für alle: Kopie im gemeinsamen Ordner, die private verschwindet', async () => {
    const { db, server, run, now } = setup();
    const own = await storePhoto(db, place('private'), image, now());
    const draft = text(`a\n${photoLine(own, 'Foto')}`);
    const note = await createNote(db, ctx, { ...draft, visibility: 'private' }, now());
    await run();
    await setVisibility(db, ctx, note.id, 'household', draft, now());
    const shared = photoHome(own, place('household'));
    expect(await row(db, note.id)).toMatchObject({ visibility: 'household', body_md: `a\n${photoLine(shared, 'Foto')}` });
    // Der offene Entwurf nennt noch den alten Ordner: gespeichert wird der neue, und die private Kopie bleibt vorgemerkt
    await saveContent(db, ctx, note.id, text(`a!\n${photoLine(own, 'Foto')}`), draft, now());
    expect((await row(db, note.id)).body_md).toBe(`a!\n${photoLine(shared, 'Foto')}`);
    await run();
    expect(server.has(shared)).toBe(true);
    await run(8);
    expect([...server.keys()]).toEqual([shared]);
  });

  it('für alle → privat: Kopie im eigenen Ordner, die gemeinsame verschwindet; und wieder zurück', async () => {
    const { db, server, run, now } = setup();
    const shared = await storePhoto(db, place('household'), image, now());
    const draft = text(photoLine(shared, 'Foto'));
    const note = await createNote(db, ctx, { ...draft, visibility: 'household' }, now());
    await run();
    const moved = await setVisibility(db, ctx, note.id, 'private', draft, now());
    const own = photoHome(shared, place('private'));
    expect(moved.body_md).toBe(photoLine(own, 'Foto'));
    await run(8);
    expect([...server.keys()]).toEqual([own]);
    await setVisibility(db, ctx, moved.id, 'household', text(moved.body_md), now());
    await run(8);
    expect([...server.keys()]).toEqual([shared]);
  });

  it('noch nicht hochgeladen und schon privat gestellt: kommt nie in den gemeinsamen Ordner', async () => {
    const { db, server, log, run, now } = setup();
    const shared = await storePhoto(db, place('household'), image, now());
    const draft = text(photoLine(shared, 'Foto'));
    const note = await createNote(db, ctx, { ...draft, visibility: 'household' }, now());
    await setVisibility(db, ctx, note.id, 'private', draft, now());
    await run();
    await run();
    expect(log).toEqual([`+${photoHome(shared, place('private'))}`]);
    expect(server.size).toBe(1);
    await run(8);
    expect(server.size).toBe(1);
    expect(await db._files.get(shared)).toBeUndefined();
  });

  it('vor dem Umstellen müssen alle Fotos da sein', async () => {
    const { db, server, files } = setup();
    const shared = `${HOUSEHOLD}/notizen/${PHOTO}`;
    const body = photoLine(shared, 'Foto');
    await expect(loadPhotos(db, files, place('private'), body)).rejects.toMatchObject({ textKey: 'notes.photo.notHere' });
    await loadPhotos(db, files, place('household'), body);
    server.set(shared, image.data);
    await loadPhotos(db, files, place('private'), body);
    expect(await db._files.get(shared)).toBeDefined();
  });

  it('andere Fassung: Fotos kommen mit in den eigenen Ordner, und sie wird fortgeschrieben statt vermehrt', async () => {
    const { db, now } = setup();
    const shared = await storePhoto(db, place('household'), image, now());
    const note = await createNote(db, ctx, { ...text(photoLine(shared, 'Foto')), visibility: 'household' }, now());
    const copy = (await keepCopy(db, note, 'theirs', { silent: true }))!;
    expect(copy).toMatchObject({ visibility: 'private', body_md: photoLine(photoHome(shared, place('private')), 'Foto') });
    const again = (await keepCopy(db, { ...note, body_md: `${note.body_md}\nmehr` }, 'theirs', { silent: true }))!;
    expect(again.id).toBe(copy.id);
    // nie geladen: Der Verweis bleibt
    const missing = `${HOUSEHOLD}/notizen/${PHOTO}`;
    const other = (await keepCopy(db, { ...note, id: crypto.randomUUID(), body_md: photoLine(missing, 'Foto') }, 'theirs', { silent: true }))!;
    expect(other.body_md).toBe(photoLine(missing, 'Foto'));
  });

  it('fast volle Notiz: Der längere eigene Ordner schneidet keinen Text ab', async () => {
    const { db, server, run, now } = setup();
    const shared = await storePhoto(db, place('household'), image, now());
    const line = photoLine(shared, 'Foto');
    const body = `${line}\n${'x'.repeat(NOTE_BODY_MAX - line.length - 1)}`;
    const note = await createNote(db, ctx, { ...text(body), visibility: 'household' }, now());
    const moved = await setVisibility(db, ctx, note.id, 'private', text(body), now());
    expect(moved.body_md).toBe(body);
    await run(8);
    expect(server.has(shared)).toBe(true);
  });

  it('mehrmals hin und her, zuletzt offline: im gemeinsamen Ordner bleibt nichts liegen', async () => {
    const { db, server, run, now } = setup();
    const own = await storePhoto(db, place('private'), image, now());
    let note = await createNote(db, ctx, { ...text(photoLine(own, 'Foto')), visibility: 'private' }, now());
    await run();
    const flip = async (to: 'private' | 'household') => {
      note = await setVisibility(db, ctx, note.id, to, text(note.body_md), now());
    };
    await flip('household');
    await run();
    await flip('private');
    await run();
    await flip('household');
    await flip('private');
    await run();
    await run(8);
    expect([...server.keys()]).toEqual([own]);
    expect(note.body_md).toBe(photoLine(own, 'Foto'));
  });

  it('andere Fassung: Das gemeinsame Foto verschwindet, wenn die gültige Fassung es nicht hat', async () => {
    for (const loser of ['mine', 'theirs'] as const) {
      const { db, server, run, now } = setup();
      const shared = await storePhoto(db, place('household'), image, now());
      const withPhoto = await createNote(db, ctx, { ...text(photoLine(shared, 'Foto')), visibility: 'household' }, now());
      await run();
      const later = new Date(now().getTime() + 1000).toISOString();
      const without = { ...withPhoto, body_md: 'ganz anders', updated_at: later };
      await db.rows('notes').put(without);
      await onNoteCollision(db, loser === 'mine' ? withPhoto : without, loser === 'mine' ? without : withPhoto);
      await run();
      await run(8);
      expect([...server.keys()]).toEqual([photoHome(shared, place('private'))]);
    }
  });

  it('Umstellen genau während des Löschens: Das Foto bleibt und wird neu hochgeladen', async () => {
    const { db, server, transport, run, now } = setup();
    const shared = await storePhoto(db, place('household'), image, now());
    const note = await createNote(db, ctx, { ...text(photoLine(shared, 'Foto')), visibility: 'household' }, now());
    await run();
    const moved = await setVisibility(db, ctx, note.id, 'private', text(note.body_md), now());
    const remove = transport.remove;
    transport.remove = async (path) => {
      transport.remove = remove;
      await remove(path);
      await setVisibility(db, ctx, moved.id, 'household', text(moved.body_md), now());
    };
    await run(8);
    await run();
    await run(8);
    expect([...server.keys()]).toEqual([shared]);
    expect(await db._files.get(shared)).toBeDefined();
  });

  it('eingefügtes Foto aus einem anderen Ordner wird beim Weiterschreiben nur einmal hochgeladen', async () => {
    const { db, log, run, now } = setup();
    const own = await storePhoto(db, place('private'), image, now());
    await createNote(db, ctx, { ...text(photoLine(own, 'Foto')), visibility: 'private' }, now());
    let note = await createNote(db, ctx, { ...text('a'), visibility: 'household' }, now());
    for (const more of ['b', 'c', 'd']) {
      note = (await saveContent(db, ctx, note.id, text(`${more}\n${photoLine(own, 'Foto')}`), text(note.body_md), now())).note;
      await run();
    }
    const shared = photoHome(own, place('household'));
    expect(log.filter((l) => l === `+${shared}`)).toHaveLength(1);
    expect(note.body_md).toBe(`d\n${photoLine(shared, 'Foto')}`);
  });

  it('noch nie gespeichert und dann privat: kommt nie in den gemeinsamen Ordner, Weiterschreiben findet die Kopie', async () => {
    const { db, log, run, now } = setup();
    const shared = await storePhoto(db, place('household'), image, now());
    const draft = text(photoLine(shared, 'Foto'));
    const note = await createNote(db, ctx, { ...draft, visibility: 'private' }, now());
    const own = photoHome(shared, place('private'));
    await run();
    await run();
    const { note: next } = await saveContent(db, ctx, note.id, text(`${draft.body_md}\nmehr`), draft, now());
    expect(next.body_md).toBe(`${photoLine(own, 'Foto')}\nmehr`);
    expect(log).toEqual([`+${own}`]);
  });

  it('neues gemeinsames Foto in eine private Notiz verschoben, dann freigegeben: bleibt erhalten', async () => {
    for (const days of [0, 8]) {
      const { db, server, run, now } = setup();
      const shared = await storePhoto(db, place('household'), image, now());
      // Der offene Entwurf nennt die ganze Zeit den gemeinsamen Ordner
      const draft = text(photoLine(shared, 'Foto'));
      const note = await createNote(db, ctx, { ...draft, visibility: 'private' }, now());
      await run(days);
      if (!days) expect(await db._files.get(shared)).toBeDefined();
      await setVisibility(db, ctx, note.id, 'household', draft, now());
      await run();
      await run(8);
      expect([...server.keys()]).toEqual([shared]);
      expect(await db._files.get(shared)).toBeDefined();
    }
  });

  it('Antwort auf das Hochladen verloren, dann privat: Das Foto verschwindet trotzdem aus dem gemeinsamen Ordner', async () => {
    const { db, server, run, now } = setup();
    const shared = await storePhoto(db, place('household'), image, now());
    const draft = text(photoLine(shared, 'Foto'));
    const note = await createNote(db, ctx, { ...draft, visibility: 'household' }, now());
    server.set(shared, image.data);
    await setVisibility(db, ctx, note.id, 'private', draft, now());
    await run();
    await run(8);
    expect([...server.keys()]).toEqual([photoHome(shared, place('private'))]);
  });

  it('steht das neue Foto noch in einer anderen gemeinsamen Notiz, wird es trotzdem hochgeladen', async () => {
    const { db, server, run, now } = setup();
    const shared = await storePhoto(db, place('household'), image, now());
    const draft = text(photoLine(shared, 'Foto'));
    const first = await createNote(db, ctx, { ...draft, visibility: 'household' }, now());
    await createNote(db, ctx, { ...draft, visibility: 'household' }, now());
    await setVisibility(db, ctx, first.id, 'private', draft, now());
    await run();
    expect(server.has(shared)).toBe(true);
  });

  it('entfernt und zurückgehalten, dann gewinnt die fremde Fassung mit dem Foto: wird gleich hochgeladen', async () => {
    const { db, server, run, now } = setup();
    const shared = await storePhoto(db, place('household'), image, now());
    const draft = text(photoLine(shared, 'Foto'));
    const note = await createNote(db, ctx, { ...draft, visibility: 'household' }, now());
    const { note: mine } = await saveContent(db, ctx, note.id, text('a'), draft, now());
    await createNote(db, ctx, { ...draft, visibility: 'private' }, now());
    expect((await db._files.get(shared))?.held).toBe(true);
    const theirs = { ...note, body_md: `${note.body_md}\nmehr`, updated_at: new Date(now().getTime() + 1000).toISOString() };
    await onNoteCollision(db, mine, theirs);
    await db.rows('notes').put(theirs);
    await run();
    expect(server.has(shared)).toBe(true);
  });

  it('Gäste speichern nichts', async () => {
    const { db, now } = setup();
    await db.rows('household_members').put({ id: crypto.randomUUID(), household_id: HOUSEHOLD, user_id: ME, role: 'guest', updated_at: now().toISOString(), deleted_at: null } as SyncRow);
    await expect(createNote(db, ctx, { ...text('a'), visibility: 'household' }, now())).rejects.toMatchObject({ textKey: 'guest.readOnly' });
  });

});
