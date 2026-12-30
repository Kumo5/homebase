import { lazy, Suspense, useCallback, useId, useRef, useState, type KeyboardEvent } from 'react';
import { ArrowLeft, Lock, Plus, Trash2, Users, X, type LucideIcon } from 'lucide-react';
import { selectClass } from '@/shared/catalog/ItemFields';
import { t, type TextKey } from '@/shared/i18n';
import { cn } from '@/shared/lib/utils';
import type { PreparedFile } from '@/shared/files/types';
import { useData } from '@/shared/sync/DataProvider';
import { Button } from '@/shared/ui/button';
import { ConfirmDialog } from '@/shared/ui/confirm-dialog';
import { Label } from '@/shared/ui/label';
import { notify } from '@/shared/ui/notify';
import { cleanTags, deriveTitle } from '../data/content';
import { defaultVisibility } from '../data/copies';
import { showError, useNoteDraft, type SaveState } from '../data/hooks';
import { loadPhotos, storePhoto } from '../data/photos';
import { photoLine } from '../data/photoText';
import { canMakePrivate, setVisibility, type Visibility } from '../data/repository';
import { NOTE_BODY_MAX, NOTE_TITLE_MAX, TAG_MAX, TAGS_MAX, type NoteRow } from '../data/tables';

import { NoteColors } from './NoteColors';

/** Erst mit dem Öffnen geladen: Der Editor ist groß, die Übersicht braucht ihn nicht */
const RichTextField = lazy(() => import('./RichTextField'));

const STATE_TEXT: Record<SaveState, TextKey> = {
  idle: 'notes.save.auto',
  pending: 'notes.save.pending',
  saved: 'notes.save.done',
  failed: 'notes.save.failed',
};

/** Schreiben mit automatischem Speichern. `note` fehlt bei einer neuen, noch leeren Notiz. */
export function NoteEditor({
  id,
  note,
  canChooseVisibility,
  knownTags,
  onDone,
  onMoved,
  onDelete,
}: {
  id: string;
  note: NoteRow | undefined;
  /** im persönlichen Haushalt gibt es niemanden, vor dem man etwas verbergen müsste */
  canChooseVisibility: boolean;
  knownTags: string[];
  /** `exists`: false, wenn eine neue Notiz leer geblieben ist (dann gibt es sie danach nicht) */
  onDone: (exists: boolean) => void;
  onMoved: (newId: string) => void;
  onDelete: (note: NoteRow) => Promise<boolean>;
}) {
  const { db, userId, householdId, files } = useData();
  const editor = useNoteDraft({ id, note, startVisibility: defaultVisibility(userId, householdId), onMoved });
  const { draft, change } = editor;
  const [asking, setAsking] = useState<Visibility | null>(null);
  const titleId = useId();
  const bodyId = useId();
  const body = useRef<{ focus: () => void }>(null);

  /** Fotos, die gerade vorbereitet werden: Erst wenn sie im Text stehen, darf die Notiz zugehen oder umziehen */
  const photos = useRef(Promise.resolve());
  const leaving = useRef(false);
  const visibility = useRef(editor.visibility);
  visibility.current = editor.visibility;

  async function finish() {
    if (leaving.current) return;
    leaving.current = true;
    await photos.current;
    leaving.current = false;
    if ((await editor.flush()) && !editor.movedAway()) onDone(!editor.leavesNothing());
  }

  const store = useCallback(
    (file: PreparedFile) => storePhoto(db, { userId, householdId, visibility: visibility.current }, file),
    [db, userId, householdId],
  );

  /** Mit der Zurück-Taste gegangen, bevor das Foto fertig war: Es kommt ans Ende der Notiz */
  const { current } = editor;
  const addLatePhoto = useCallback(
    (path: string, alt: string) => {
      const text = current().body_md;
      const body_md = `${text}${text.trim() ? '\n\n' : ''}${photoLine(path, alt)}`;
      if ([...body_md].length <= NOTE_BODY_MAX) change({ body_md });
      else notify.error(t('notes.save.tooLong'));
    },
    [current, change],
  );

  async function changeVisibility(next: Visibility) {
    try {
      await photos.current;
      await loadPhotos(db, files, { userId, householdId, visibility: next }, editor.current().body_md);
    } catch (error) {
      return showError(error, 'Fotos umstellen');
    }
    await photos.current; // währenddessen gewählt
    // Freigeben: erst speichern. Privat stellen: gerade NICHT mehr speichern, sonst stünde das zuletzt Getippte noch in der
    // gemeinsamen Notiz; der Entwurf geht direkt in die private. Ein schon laufendes Speichern wird nur abgewartet.
    if (next === 'private') editor.stop();
    if (!(await editor.flush())) return editor.resume();
    if (editor.movedAway()) return editor.resume();
    editor.stop();
    if (!editor.exists()) {
      editor.chooseVisibility(next);
      return editor.resume();
    }
    try {
      const result = await setVisibility(db, { userId, householdId }, id, next, editor.current());
      if (result.id !== id) onMoved(result.id);
      else editor.resume();
    } catch (error) {
      editor.resume();
      showError(error, 'Sichtbarkeit ändern');
    }
  }

  const locked = Boolean(note && note.visibility === 'household' && !canMakePrivate(note, userId));

  return (
    <div className="flex pc:max-w-3xl flex-col gap-4">
      <div className="page-top flex items-center gap-2">
        <Button variant="ghost" className="text-muted-foreground app:px-2 pc:-ml-3" onClick={() => void finish()}>
          <ArrowLeft />
          {t('notes.done')}
        </Button>
        <p role={editor.state === 'failed' ? 'alert' : undefined} className={cn('ml-auto text-sm', editor.state === 'failed' ? 'text-destructive' : 'text-muted-foreground')}>
          {t(STATE_TEXT[editor.state])}
        </p>
      </div>

      <div className="flex flex-col gap-2">
        <Label htmlFor={titleId} className="text-[15px]">
          {t('notes.field.title')}
        </Label>
        <input
          id={titleId}
          value={draft.title}
          onChange={(e) => change({ title: e.target.value })}
          maxLength={NOTE_TITLE_MAX}
          placeholder={draft.body_md.trim() ? deriveTitle(draft.body_md) : t('notes.field.titlePlaceholder')}
          autoComplete="off"
          enterKeyHint="next"
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
            e.preventDefault();
            body.current?.focus();
          }}
          className={cn(selectClass, 'font-semibold')}
        />
      </div>

      {canChooseVisibility || editor.visibility === 'private' ? (
        <VisibilityChoice
          value={editor.visibility}
          locked={locked}
          onChange={(next) => {
            // Noch nichts gespeichert: einfach umschalten. Sonst erst fragen.
            if (note || draft.title.trim() || draft.body_md.trim()) setAsking(next);
            else editor.chooseVisibility(next);
          }}
        />
      ) : null}

      <div className="flex flex-col gap-2">
        <Label id={`${bodyId}-label`} htmlFor={bodyId} className="text-[15px]" onClick={() => body.current?.focus()}>
          {t('notes.field.body')}
        </Label>
        <Suspense fallback={<div className="h-68" aria-busy="true" />}>
          <RichTextField
            ref={body}
            id={bodyId}
            labelId={`${bodyId}-label`}
            value={draft.body_md}
            onChange={(body_md) => change({ body_md })}
            autoFocus={!note}
            onStore={store}
            onPreparing={(work) => {
              photos.current = Promise.all([photos.current, work]).then(() => undefined);
            }}
            onLatePhoto={addLatePhoto}
          />
        </Suspense>
      </div>

      <div className="flex flex-col gap-2">
        <p id={`${bodyId}-color`} className="text-[15px] font-medium">
          {t('notes.color')}
        </p>
        <NoteColors labelId={`${bodyId}-color`} value={editor.color} onChange={editor.chooseColor} />
      </div>

      <TagField tags={draft.tags} known={knownTags} onChange={(tags) => change({ tags })} />

      {note ? (
        <Button
          variant="ghost"
          className="-ml-3 self-start text-destructive"
          onClick={() => {
            void (async () => {
              if (leaving.current) return;
              leaving.current = true;
              await photos.current;
              leaving.current = false;
              if (!(await editor.flush()) || editor.movedAway()) return;
              editor.stop();
              if (!(await onDelete(note))) editor.resume();
            })();
          }}
        >
          <Trash2 />
          {t('notes.delete')}
        </Button>
      ) : null}

      <ConfirmDialog
        open={asking !== null}
        onOpenChange={(open) => {
          if (!open) setAsking(null);
        }}
        title={t(asking === 'private' ? 'notes.unshare.title' : 'notes.share.title')}
        description={t(asking === 'private' ? 'notes.unshare.text' : 'notes.share.text')}
        confirmLabel={t(asking === 'private' ? 'notes.unshare.confirm' : 'notes.share.confirm')}
        onConfirm={() => {
          if (asking) void changeVisibility(asking);
        }}
      />
    </div>
  );
}

function VisibilityChoice({ value, locked, onChange }: { value: Visibility; locked: boolean; onChange: (value: Visibility) => void }) {
  const options: { value: Visibility; icon: LucideIcon; label: TextKey }[] = [
    { value: 'private', icon: Lock, label: 'notes.private' },
    { value: 'household', icon: Users, label: 'notes.shared' },
  ];
  return (
    <div className="flex flex-col gap-2">
      <div role="group" aria-label={t('notes.field.visibility')} className="grid grid-cols-2 gap-1 rounded-xl bg-muted p-1">
        {options.map(({ value: option, icon: Icon, label }) => (
          <button
            key={option}
            type="button"
            aria-pressed={value === option}
            disabled={locked && value !== option}
            onClick={() => value !== option && onChange(option)}
            className={cn(
              'flex min-h-11 items-center justify-center gap-2 rounded-lg px-2 text-[15px] font-medium transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none disabled:opacity-50',
              value === option ? 'bg-primary font-semibold text-primary-foreground' : 'text-muted-foreground hover:text-foreground',
            )}
          >
            <Icon aria-hidden className="size-4" />
            {t(label)}
          </button>
        ))}
      </div>
      <p className="text-sm text-muted-foreground">
        {t(locked ? 'notes.field.notCreator' : value === 'private' ? 'notes.field.privateHint' : 'notes.field.sharedHint')}
      </p>
    </div>
  );
}

function TagField({ tags, known, onChange }: { tags: string[]; known: string[]; onChange: (tags: string[]) => void }) {
  const [text, setText] = useState('');
  const id = useId();
  const full = tags.length >= TAGS_MAX;
  const free = known.filter((k) => !tags.some((own) => own.toLowerCase() === k.toLowerCase()));

  function add(value: string) {
    setText('');
    // Schreibweise eines schon benutzten Stichworts übernehmen
    const names = value.split(',').map((raw) => {
      const [tag] = cleanTags([raw]);
      return known.find((k) => k.toLowerCase() === tag?.toLowerCase()) ?? tag ?? '';
    });
    const next = cleanTags([...tags, ...names]);
    if (next.length !== tags.length) onChange(next);
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
    e.preventDefault();
    add(text);
  }

  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor={id} className="text-[15px]">
        {t('notes.field.tags')}
      </Label>
      {tags.length ? (
        <ul className="flex flex-wrap gap-2">
          {tags.map((tag) => (
            <li key={tag}>
              <button
                type="button"
                aria-label={t('notes.field.tagRemove', { tag })}
                onClick={() => onChange(tags.filter((other) => other !== tag))}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-border bg-card px-4 text-[15px] font-medium hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
              >
                {tag}
                <X aria-hidden className="size-4 text-muted-foreground" />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="flex gap-2">
        <input
          id={id}
          value={text}
          // Ein Komma schließt ein Stichwort ab (Tastaturen am Handy melden es nicht als Taste)
          onChange={(e) => (e.target.value.includes(',') ? add(e.target.value) : setText(e.target.value))}
          onKeyDown={onKeyDown}
          // Getippt und dann woanders hingetippt: nicht verlieren
          onBlur={() => text.trim() && add(text)}
          disabled={full}
          maxLength={TAG_MAX + 1}
          list={`${id}-known`}
          autoComplete="off"
          enterKeyHint="done"
          aria-describedby={`${id}-hint`}
          className={cn(selectClass, 'min-w-0 flex-1')}
        />
        <datalist id={`${id}-known`}>
          {free.map((k) => (
            <option key={k} value={k} />
          ))}
        </datalist>
        <Button type="button" variant="outline" size="icon" aria-label={t('notes.field.tagsAdd')} disabled={full || !text.trim()} onClick={() => add(text)}>
          <Plus />
        </Button>
      </div>
      <p id={`${id}-hint`} className="text-sm text-muted-foreground">
        {t('notes.field.tagsHint')}
      </p>
    </div>
  );
}
