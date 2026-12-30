import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { reportError, toUserMessage } from '@/shared/errors/errors';
import { t } from '@/shared/i18n';
import { useData } from '@/shared/sync/DataProvider';
import { compareTs } from '@/shared/sync/time';
import { notify } from '@/shared/ui/notify';
import { EMPTY_NOTE, hasChanges, isBlank, toDraft, type NoteContent } from './content';
import { createNote, deleteNote, saveContent, setColor, type Visibility } from './repository';
import type { NoteRow } from './tables';
import { visibleNotes } from './views';

export function showError(error: unknown, context: string) {
  reportError(error, context);
  notify.error(toUserMessage(error));
}

export type NotesData = {
  notes: NoteRow[];
  /** Konto → Anzeigename, auch von Ausgetretenen und gelöschten Konten */
  creators: Map<string, string>;
};

/** Notizen für Seite und Kachel, live und nur aus dem aktiven Haushalt (docs/VISION.md 1a) */
export function useNotes(): NotesData | undefined {
  const { db, userId, householdId } = useData();
  const raw = useLiveQuery(async () => {
    const [notes, memberships] = await Promise.all(
      ['notes', 'household_members'].map((table) => db.rows(table).where('household_id').equals(householdId).toArray()),
    );
    return { householdId, notes: visibleNotes(notes as NoteRow[], userId), memberships: memberships! };
  }, [db, userId, householdId]);

  return useMemo(() => {
    // Beim Haushaltswechsel liefert die Abfrage kurz noch den alten Stand: nichts davon zeigen
    if (!raw || raw.householdId !== householdId) return undefined;
    const creators = new Map<string, string>();
    for (const m of raw.memberships) {
      if (typeof m.user_id !== 'string') continue;
      const name = typeof m.display_name === 'string' ? m.display_name.trim() : '';
      creators.set(m.user_id, name || t('members.unnamed'));
    }
    return { notes: raw.notes, creators };
  }, [raw, householdId]);
}

const SAVE_DELAY_MS = 600;
export type SaveState = 'idle' | 'pending' | 'saved' | 'failed';

/**
 * Entwurf einer Notiz mit automatischem Speichern: kurz nach dem Tippen, beim Verlassen und wenn die App in den
 * Hintergrund geht. Eine neue Notiz entsteht erst mit dem ersten Zeichen. Kommt von außen eine neue Fassung und hier
 * ist nichts offen, wird sie übernommen; ist etwas offen, behält `saveContent` beide.
 */
export function useNoteDraft({
  id,
  note,
  startVisibility,
  onMoved,
}: {
  id: string;
  /** undefined = noch nicht angelegt */
  note: NoteRow | undefined;
  startVisibility: Visibility;
  /** Die Notiz gab es nicht mehr, der Text steht jetzt in einer eigenen */
  onMoved: (newId: string) => void;
}) {
  const { db, userId, householdId } = useData();
  const [draft, setDraft] = useState<NoteContent>(() => (note ? toDraft(note) : EMPTY_NOTE));
  const [visibility, setVisibility] = useState<Visibility>(note?.visibility ?? startVisibility);
  const [color, showColor] = useState<string | null>(note?.color ?? null);
  const [state, setState] = useState<SaveState>('idle');
  /** Alles, was das Speichern außerhalb des Zeichnens braucht */
  const live = useRef({
    /** ändert sich, wenn der Text in eine eigene Notiz umziehen musste */
    id,
    draft,
    /** Entwurf beim letzten Laden oder Speichern: Ohne Unterschied dazu wird nichts gespeichert */
    opened: draft,
    visibility,
    color,
    /** gespeicherter Stand, auf dem der Entwurf beruht; null = noch nicht angelegt */
    base: note ? (note as NoteContent) : null,
    savedAt: note?.updated_at ?? '',
    startedNew: !note,
    stopped: false,
    mounted: true,
    timer: 0,
    queue: Promise.resolve(true),
  });
  const moved = useRef(onMoved);
  moved.current = onMoved;

  const isDirty = useCallback(() => {
    const l = live.current;
    return hasChanges(l.draft, l.opened, l.base);
  }, []);

  /** Speichert sofort; nacheinander, nie zwei zugleich. false = hat nicht geklappt */
  const flush = useCallback((): Promise<boolean> => {
    const l = live.current;
    window.clearTimeout(l.timer);
    l.queue = l.queue.then(async () => {
      if (l.stopped || !isDirty()) return true;
      const content = l.draft;
      const ctx = { userId, householdId };
      try {
        let saved: NoteRow;
        if (!l.base) {
          saved = await createNote(db, ctx, { ...content, id: l.id, visibility: l.visibility, color: l.color });
        } else {
          const result = await saveContent(db, ctx, l.id, content, l.base);
          saved = result.note;
          if (result.moved) {
            // Weiter in der neuen Notiz: Was bis zu ihrem Öffnen noch getippt wird, landet auch dort
            l.id = saved.id;
            notify.important(t('notes.copy.gone'));
            if (l.mounted) moved.current(saved.id);
          }
        }
        l.base = { title: saved.title, body_md: saved.body_md, tags: saved.tags };
        l.opened = content;
        l.savedAt = saved.updated_at;
        if (l.mounted) setState(isDirty() ? 'pending' : 'saved');
        return true;
      } catch (error) {
        showError(error, 'Notiz speichern');
        if (l.mounted) setState('failed');
        return false;
      }
    });
    return l.queue;
  }, [db, userId, householdId, isDirty]);

  const change = useCallback(
    (patch: Partial<NoteContent>) => {
      const l = live.current;
      l.draft = { ...l.draft, ...patch };
      setDraft(l.draft);
      window.clearTimeout(l.timer);
      if (!isDirty()) {
        setState((s) => (s === 'idle' ? s : 'saved'));
        return;
      }
      setState('pending');
      l.timer = window.setTimeout(() => void flush(), SAVE_DELAY_MS);
    },
    [flush, isDirty],
  );

  /** Neu angefangen und (wieder) leer: Beim Verlassen bleibt keine Notiz zurück */
  const leavesNothing = useCallback(() => live.current.startedNew && isBlank(live.current.draft), []);

  /** Vor dem Löschen oder Umziehen: Danach darf kein Speichern mehr nachkommen */
  const stop = useCallback(() => {
    live.current.stopped = true;
    window.clearTimeout(live.current.timer);
  }, []);
  const resume = useCallback(() => {
    live.current.stopped = false;
    // Was inzwischen getippt wurde, nachholen
    void flush();
  }, [flush]);

  /** Ist die Notiz schon angelegt? */
  const exists = useCallback(() => live.current.base !== null, []);
  const movedAway = useCallback(() => live.current.id !== id, [id]);
  const current = useCallback(() => live.current.draft, []);

  const chooseVisibility = useCallback((next: Visibility) => {
    live.current.visibility = next;
    setVisibility(next);
  }, []);

  /** Gilt sofort; bei einer noch leeren Notiz mit dem ersten Speichern. Wartet, falls die Notiz gerade erst angelegt wird. */
  const chooseColor = useCallback(
    (next: string | null) => {
      const l = live.current;
      l.color = next;
      showColor(next);
      l.queue = l.queue.then(async (ok) => {
        // Gelöscht oder umgezogen, während es wartete
        if (!l.base || l.stopped) return ok;
        await setColor(db, { userId, householdId }, l.id, next).catch((error: unknown) => showError(error, 'Farbe der Notiz'));
        return ok;
      });
    },
    [db, userId, householdId],
  );

  // Neue Fassung von außen
  useEffect(() => {
    const l = live.current;
    if (!note || note.id !== l.id || !l.base || compareTs(note.updated_at, l.savedAt) <= 0 || isDirty()) return;
    l.base = { title: note.title, body_md: note.body_md, tags: note.tags };
    l.savedAt = note.updated_at;
    l.draft = toDraft(note);
    l.opened = l.draft;
    setDraft(l.draft);
  }, [note, isDirty]);

  useEffect(() => {
    const l = live.current;
    l.mounted = true;
    const onHide = () => {
      if (document.visibilityState === 'hidden') void flush();
    };
    const onPageHide = () => void flush();
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', onPageHide);
      l.mounted = false;
      void flush().then(() => {
        if (l.mounted || l.stopped || !l.base || !leavesNothing()) return;
        return deleteNote(db, { userId, householdId }, l.id).catch((e: unknown) => reportError(e, 'Leere Notiz entfernen'));
      });
    };
  }, [db, userId, householdId, flush, leavesNothing]);

  return {
    draft,
    change,
    flush,
    stop,
    resume,
    leavesNothing,
    exists,
    movedAway,
    current,
    state,
    visibility: note?.visibility ?? visibility,
    chooseVisibility,
    color: note ? (note.color ?? null) : color,
    chooseColor,
  };
}
