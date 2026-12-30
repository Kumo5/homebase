import type { HomebaseDB } from '@/shared/db/database';
import { createRow, restoreRow, softDeleteRow, updateRow } from '@/shared/db/repository';
import { AppError } from '@/shared/errors/errors';
import { cleanContent, equalContent, sameText, toDraft, type NoteContent } from './content';
import { keepCopy } from './copies';
import { setCheck } from './markdown';
import { dropPhotos, housePhotos, keepPhotos } from './photos';
import { noteWriteSchema, type NoteRow } from './tables';

/**
 * Datenzugriff der Notizen. Alles läuft lokal über das Basis-Repository (Outbox → Sync).
 * Die Oberfläche ruft nur diese Funktionen auf, nie Dexie direkt zum Schreiben.
 */
export type NoteContext = { userId: string; householdId: string };
export type Visibility = NoteRow['visibility'];

function inTransaction<T>(db: HomebaseDB, work: () => Promise<T>): Promise<T> {
  // household_members: Gast-Sperre in putRow; _meta: Merker für die „andere Fassung“; _files, _file_deletes: Fotos
  return db.transaction('rw', [db.rows('notes'), db.rows('household_members'), db._outbox, db._meta, db._files, db._file_deletes], work);
}

const find = async (db: HomebaseDB, ctx: NoteContext, id: string) => {
  const note = (await db.rows('notes').get(id)) as NoteRow | undefined;
  return note && !note.deleted_at && note.household_id === ctx.householdId ? note : undefined;
};

async function open(db: HomebaseDB, ctx: NoteContext, id: string): Promise<NoteRow> {
  const note = await find(db, ctx, id);
  if (!note) throw new AppError('notes.error.gone');
  return note;
}

/** Darf dieses Konto die Notiz auf „Nur für mich“ stellen? (Die Datenbank prüft dasselbe.) */
export function canMakePrivate(note: Pick<NoteRow, 'created_by'>, userId: string): boolean {
  return note.created_by === userId;
}

/** `visibility` ist Pflicht: Wer eine Notiz sieht, soll nie von einer stillen Vorgabe abhängen. */
export function createNote(
  db: HomebaseDB,
  ctx: NoteContext,
  input: NoteContent & { visibility: Visibility; id?: string; pinned?: boolean; color?: string | null },
  now = new Date(),
): Promise<NoteRow> {
  const { visibility, id, pinned = false, color = null, ...content } = input;
  return inTransaction(db, async () => {
    const clean = cleanContent(content);
    const body_md = await housePhotos(db, { ...ctx, visibility }, clean.body_md, now);
    const data = { ...clean, body_md, pinned, color, visibility, moved_to_private: false };
    noteWriteSchema.parse({ ...data, deleted_at: null });
    return (await createRow(db, 'notes', id ? { ...data, id } : data, ctx, now)) as NoteRow;
  });
}

/**
 * Inhalt speichern. `base` ist der Stand, auf dem der Entwurf beruht. Hat inzwischen jemand anderes den Text geändert,
 * bleibt dessen Fassung als eigene Notiz erhalten. Gibt es die Notiz nicht mehr, geht der Entwurf auch nicht verloren:
 * `moved` ist dann die eigene Notiz, in der er jetzt steht.
 */
export function saveContent(
  db: HomebaseDB,
  ctx: NoteContext,
  id: string,
  draft: NoteContent,
  base: NoteContent,
  now = new Date(),
): Promise<{ note: NoteRow; moved: boolean }> {
  return inTransaction(db, async () => {
    const data = cleanContent(draft);
    const note = await find(db, ctx, id);
    if (!note) {
      const old = (await db.rows('notes').get(id)) as NoteRow | undefined;
      const copy = old && old.household_id === ctx.householdId ? await keepCopy(db, { ...old, ...data }, 'mine', { silent: true }) : null;
      if (!copy) throw new AppError('notes.error.gone');
      return { note: copy, moved: true };
    }
    data.body_md = await housePhotos(db, { ...ctx, visibility: note.visibility }, data.body_md, now, note.body_md);
    if (equalContent(data, note)) return { note, moved: false };
    if (!sameText(note, base) && !sameText(note, data)) await keepCopy(db, note, 'theirs');
    noteWriteSchema.parse({ ...note, ...data });
    await dropPhotos(db, note.body_md, data.body_md, now);
    return { note: (await updateRow(db, 'notes', id, data, now)) as NoteRow, moved: false };
  });
}

/** Häkchen in der Leseansicht. false = Den Punkt gibt es im aktuellen Text nicht mehr. */
export function checkItem(
  db: HomebaseDB,
  ctx: NoteContext,
  id: string,
  item: { shown: string; offset: number; checked: boolean },
  now = new Date(),
): Promise<boolean> {
  return inTransaction(db, async () => {
    const note = await open(db, ctx, id);
    const body_md = setCheck(note.body_md, item.shown, item.offset, item.checked);
    if (body_md === null) return false;
    if (body_md !== note.body_md) await updateRow(db, 'notes', id, { body_md }, now);
    return true;
  });
}

export function setPinned(db: HomebaseDB, ctx: NoteContext, id: string, pinned: boolean, now = new Date()): Promise<void> {
  return inTransaction(db, async () => {
    const note = await open(db, ctx, id);
    if (note.pinned !== pinned) await updateRow(db, 'notes', id, { pinned }, now);
  });
}

/** Farbe der Notiz; null = keine */
export function setColor(db: HomebaseDB, ctx: NoteContext, id: string, color: string | null, now = new Date()): Promise<void> {
  return inTransaction(db, async () => {
    const note = await open(db, ctx, id);
    if ((note.color ?? null) === color) return;
    noteWriteSchema.parse({ ...note, color });
    await updateRow(db, 'notes', id, { color }, now);
  });
}

/**
 * „Nur für mich“ ↔ „Für alle“. Gemeinsam → privat ist ein Umzug: Die gemeinsame Zeile wird endgültig gelöscht und behält
 * den Inhalt, den die anderen schon kennen; der Entwurf steht nur in der privaten Kopie mit neuer ID (Rückgabe).
 * Fotos kommen als Kopie in den jeweils anderen Ordner, die bisherigen verschwinden nach der üblichen Wartezeit.
 */
export function setVisibility(
  db: HomebaseDB,
  ctx: NoteContext,
  id: string,
  visibility: Visibility,
  draft: NoteContent,
  now = new Date(),
): Promise<NoteRow> {
  return inTransaction(db, async () => {
    const note = await open(db, ctx, id);
    const data = cleanContent(draft);
    if (note.visibility === visibility) return note;
    if (visibility === 'household') {
      // Text nicht geändert: Dann bleibt er auch beim Freigeben Zeichen für Zeichen stehen
      const text = equalContent(draft, toDraft(note)) ? { body_md: note.body_md } : data;
      const changes = { ...text, visibility, body_md: await housePhotos(db, { ...ctx, visibility }, text.body_md, now) };
      noteWriteSchema.parse({ ...note, ...changes });
      await dropPhotos(db, note.body_md + data.body_md, changes.body_md, now);
      return (await updateRow(db, 'notes', id, changes, now)) as NoteRow;
    }
    if (!canMakePrivate(note, ctx.userId)) throw new AppError('notes.field.notCreator');
    await updateRow(db, 'notes', id, { deleted_at: now.toISOString(), moved_to_private: true }, now);
    const moved = await createNote(db, ctx, { ...data, visibility, pinned: note.pinned, color: note.color }, now);
    await dropPhotos(db, note.body_md + data.body_md, moved.body_md, now, { holdUnsent: true });
    return moved;
  });
}

export function deleteNote(db: HomebaseDB, ctx: NoteContext, id: string, now = new Date()): Promise<void> {
  return inTransaction(db, async () => {
    const note = await open(db, ctx, id);
    await softDeleteRow(db, 'notes', id, now);
    await dropPhotos(db, note.body_md, '', now);
  });
}

/** „Rückgängig“ nach dem Löschen. Eine privat gestellte Notiz kommt nie zurück. */
export function restoreNote(db: HomebaseDB, id: string, now = new Date()): Promise<void> {
  return inTransaction(db, async () => {
    const note = (await db.rows('notes').get(id)) as NoteRow | undefined;
    if (!note || note.moved_to_private) return;
    await restoreRow(db, 'notes', id, now);
    await keepPhotos(db, note.body_md);
  });
}
