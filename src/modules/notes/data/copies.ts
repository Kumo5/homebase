import type { HomebaseDB } from '@/shared/db/database';
import { createRow, isGuestIn, updateRow } from '@/shared/db/repository';
import { personalHouseholdId } from '@/shared/household/ids';
import { t } from '@/shared/i18n';
import { compareTs } from '@/shared/sync/time';
import type { SyncRow } from '@/shared/sync/types';
import { notify } from '@/shared/ui/notify';
import { cleanTags, deriveTitle, sameText, type NoteContent } from './content';
import { dropPhotos, housePhotos, keepPhotos } from './photos';
import { ignoringFolders } from './photoText';
import type { NoteRow } from './tables';

/**
 * Gleichzeitig geändert (docs/SYNC.md 4f): Die neuere Fassung gilt, die andere bleibt als eigene Notiz erhalten.
 * Diese Kopie sieht nur, auf wessen Gerät es aufgefallen ist.
 */
export async function onNoteCollision(db: HomebaseDB, mineRow: SyncRow, serverRow: SyncRow | null): Promise<'server' | 'newer'> {
  const mine = mineRow as NoteRow;
  const server = serverRow as NoteRow | null;
  // Woanders schon für alle freigegeben oder endgültig privat gestellt: notes_guard verwirft jede hier noch wartende Fassung
  const refused = Boolean(server && (server.moved_to_private || (server.visibility === 'household' && mine.visibility === 'private')));
  const verdict = refused ? 'server' : 'newer';
  const mineLoses = !server || refused || (!mine.moved_to_private && compareTs(mine.updated_at, server.updated_at) < 0);
  const lost = mineLoses ? mine : server!;
  const winner = mineLoses ? server : mine;
  // Hier vielleicht schon entfernt oder zurückgehalten: Was die gültige Fassung nennt, wird gebraucht
  if (winner && !winner.deleted_at) await keepPhotos(db, winner.body_md);
  if (lost.deleted_at) return verdict;
  // Selbst gelöscht oder privat gestellt: Das war gewollt, davon bleibt nichts übrig
  if (!mineLoses && mine.deleted_at) {
    await dropPhotos(db, lost.body_md, '');
    return verdict;
  }
  // Von der Farbe weiß dieses Gerät noch gar nichts (Zeile von vor 0026): Dann darf es sie auch nicht löschen
  if (!mineLoses && mine.color === undefined && server!.color) await db.rows('notes').update(mine.id, { color: server!.color });
  // (auch wenn der Gewinner gelöscht ist: Wer nur abgehakt oder angeheftet hat, hat nichts Neues geschrieben)
  if (winner && sameText(lost, winner)) return verdict;
  const copy = await keepCopy(db, lost, mineLoses ? 'mine' : 'theirs');
  // Die Fotos liegen jetzt bei der Kopie: Was die gültige Fassung nicht braucht, soll nicht im gemeinsamen Ordner bleiben
  const used = (winner && !winner.deleted_at ? winner.body_md : '') + '\n' + (copy?.body_md ?? '');
  if (copy) await dropPhotos(db, lost.body_md, used, new Date(), { holdUnsent: true });
  return verdict;
}

/**
 * Neues steht auf „Nur für mich“. Ausnahme ist der persönliche Haushalt: Den sieht ohnehin nie jemand anderes, dort gibt
 * es die Auswahl nicht, und die Notizen sollen im Export nicht fehlen.
 */
export function defaultVisibility(userId: string, householdId: string): 'private' | 'household' {
  return householdId === personalHouseholdId(userId) ? 'household' : 'private';
}

/** Wessen Fassung verloren hat. Getrennt gemerkt, sonst passten eigene und fremde Texte abwechselnd nie zusammen. */
export type CopyKind = 'mine' | 'theirs';
const metaKey = (kind: CopyKind, noteId: string) => `notes.copy:${kind}:${noteId}`;
type CopyMark = { id: string; updatedAt: string; /** ohne „(andere Fassung)“ */ title: string };

/**
 * Wurde nur weitergeschrieben, steckt also ALLES Alte noch in der neuen Fassung? Jede alte Zeile braucht eine eigene neue,
 * die genauso beginnt. Bewusst ohne Toleranz für Tippkorrekturen: „Montag“ und „Sonntag“ lassen sich nicht sicher
 * unterscheiden. Im Zweifel entsteht eine weitere Kopie statt eines Verlusts.
 */
function grewFrom(old: NoteContent, next: NoteContent): boolean {
  // Ein aus dem Text abgeleiteter Titel steht dort ohnehin
  const titleKept = continues(old.title, next.title) || old.title === deriveTitle(old.body_md);
  const free = ignoringFolders(next.body_md).split('\n');
  const take = (index: number) => index >= 0 && free.splice(index, 1).length > 0;
  const rest = ignoringFolders(old.body_md).split('\n').filter((line) => line.trim() && !take(free.indexOf(line)));
  return titleKept && rest.every((line) => take(free.findIndex((l) => continues(line.trimEnd(), l))));
}

/** „Ei“ ist nicht der Anfang von „Eis“: Nach dem Alten darf kein Buchstabe folgen */
const continues = (old: string, next: string) =>
  next.startsWith(old) && !/^\p{L}/u.test(next.slice(old.length)) && keepsNumbers(old, next);

/** „Zimmer 1“ ist nicht der Anfang von „Zimmer 12“ */
function keepsNumbers(old: string, next: string): boolean {
  const numbers: string[] = next.match(/\d+/g) ?? [];
  return (old.match(/\d+/g) ?? []).every((n) => {
    const index = numbers.indexOf(n);
    return index >= 0 && numbers.splice(index, 1).length > 0;
  });
}

/**
 * Legt die verlorene Fassung als eigene Notiz ab. Schreiben zwei gleichzeitig, käme das bei jedem Abgleich vor:
 * Solange die vorige Kopie unberührt ist und nur länger würde, wird sie fortgeschrieben statt vermehrt.
 */
export async function keepCopy(db: HomebaseDB, lost: NoteRow, kind: CopyKind, { silent = false } = {}): Promise<NoteRow | null> {
  if (!db.userId || (await isGuestIn(db, lost.household_id))) return null;
  const visibility = defaultVisibility(db.userId, lost.household_id);
  const content: NoteContent = {
    title: t('notes.copy.title', { title: [...lost.title].slice(0, 170).join('') }),
    // Ein Foto, das dieses Gerät nie geladen hat, bleibt ein Verweis auf das gemeinsame
    body_md: await housePhotos(db, { householdId: lost.household_id, userId: db.userId, visibility }, lost.body_md),
    tags: lost.tags,
  };
  const color = lost.color ?? null;
  const mark = (await db._meta.get(metaKey(kind, lost.id)))?.value as CopyMark | undefined;
  const previous = mark ? ((await db.rows('notes').get(mark.id)) as NoteRow | undefined) : undefined;
  let copy: NoteRow;
  // compareTs: Vom Server kommt dieselbe Zeit als „+00:00“ zurück statt als „Z“
  const untouched = previous && !previous.deleted_at && compareTs(previous.updated_at, mark!.updatedAt) === 0;
  if (untouched && grewFrom({ ...previous, title: mark!.title }, lost)) {
    const tags = cleanTags([...content.tags, ...previous.tags]);
    copy = (await updateRow(db, 'notes', previous.id, { ...content, tags, color })) as NoteRow;
  } else {
    copy = (await createRow(
      db,
      'notes',
      { ...content, color, pinned: false, visibility, moved_to_private: false },
      { userId: db.userId, householdId: lost.household_id },
    )) as NoteRow;
    if (!silent) notify.important(t('notes.copy.kept', { title: lost.title }));
  }
  await db._meta.put({ key: metaKey(kind, lost.id), value: { id: copy.id, updatedAt: copy.updated_at, title: lost.title } satisfies CopyMark });
  return copy;
}
