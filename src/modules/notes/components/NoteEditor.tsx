import { useId, useLayoutEffect, useRef, useState, type ChangeEvent, type KeyboardEvent } from 'react';
import { ArrowLeft, Bold, Heading, List, ListChecks, Lock, Plus, Trash2, Users, X, type LucideIcon } from 'lucide-react';
import { selectClass } from '@/shared/catalog/ItemFields';
import { t, type TextKey } from '@/shared/i18n';
import { cn } from '@/shared/lib/utils';
import { useData } from '@/shared/sync/DataProvider';
import { Button } from '@/shared/ui/button';
import { ConfirmDialog } from '@/shared/ui/confirm-dialog';
import { Label } from '@/shared/ui/label';
import { cleanTags, deriveTitle } from '../data/content';
import { defaultVisibility } from '../data/copies';
import { showError, useNoteDraft, type SaveState } from '../data/hooks';
import { applyFormat, continueList, type Edit, type Format } from '../data/markdown';
import { canMakePrivate, setVisibility, type Visibility } from '../data/repository';
import { NOTE_BODY_MAX, NOTE_TITLE_MAX, TAG_MAX, TAGS_MAX, type NoteRow } from '../data/tables';

const FORMATS: { format: Format; icon: LucideIcon; label: TextKey }[] = [
  { format: 'heading', icon: Heading, label: 'notes.format.heading' },
  { format: 'bold', icon: Bold, label: 'notes.format.bold' },
  { format: 'list', icon: List, label: 'notes.format.list' },
  { format: 'check', icon: ListChecks, label: 'notes.format.check' },
];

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
  const { db, userId, householdId } = useData();
  const editor = useNoteDraft({ id, note, startVisibility: defaultVisibility(userId, householdId), onMoved });
  const { draft, change } = editor;
  const [asking, setAsking] = useState<Visibility | null>(null);
  const titleId = useId();
  const bodyId = useId();
  const area = useRef<HTMLTextAreaElement>(null);
  /** Auswahl, die nach dem nächsten Zeichnen gelten soll */
  const selection = useRef<Edit | null>(null);

  useLayoutEffect(() => {
    const el = area.current;
    if (!el) return;
    // Wächst mit dem Text; wo der Browser das selbst kann, übernimmt er es (field-sizing)
    if (!CSS.supports('field-sizing', 'content')) {
      el.style.height = 'auto';
      el.style.height = `${el.scrollHeight + 2}px`;
    }
    if (selection.current) {
      el.setSelectionRange(selection.current.start, selection.current.end);
      selection.current = null;
    }
  }, [draft.body_md]);

  function apply(edit: Edit) {
    selection.current = edit;
    change({ body_md: edit.text });
  }

  function onBody(event: ChangeEvent<HTMLTextAreaElement>) {
    const { value, selectionStart } = event.target;
    // Genau ein Umbruch dazugekommen: Eingabetaste, also eine Liste weiterführen
    const pressedEnter = value.length === draft.body_md.length + 1 && value[selectionStart - 1] === '\n';
    const edit = pressedEnter ? continueList(value, selectionStart) : null;
    if (edit) apply(edit);
    else change({ body_md: value });
  }

  function format(kind: Format) {
    const el = area.current;
    if (!el) return;
    el.focus();
    apply(applyFormat({ text: draft.body_md, start: el.selectionStart, end: el.selectionEnd }, kind));
  }

  async function finish() {
    if ((await editor.flush()) && !editor.movedAway()) onDone(!editor.leavesNothing());
  }

  async function changeVisibility(next: Visibility) {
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
    <div className="flex max-w-3xl flex-col gap-4">
      <div className="flex items-center gap-2 max-md:pr-10">
        <Button variant="ghost" className="-ml-3 text-muted-foreground" onClick={() => void finish()}>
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
            area.current?.focus();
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
        <Label htmlFor={bodyId} className="text-[15px]">
          {t('notes.field.body')}
        </Label>
        <div role="toolbar" aria-label={t('notes.format.label')} className="sticky top-0 z-10 -mx-1 flex gap-1 bg-background px-1 py-1">
          {FORMATS.map(({ format: kind, icon: Icon, label }) => (
            <Button
              key={kind}
              type="button"
              variant="outline"
              size="icon"
              aria-label={t(label)}
              title={t(label)}
              // Das Textfeld behält den Fokus, sonst klappt am Handy die Tastatur zu
              onPointerDown={(e) => e.preventDefault()}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => format(kind)}
            >
              <Icon />
            </Button>
          ))}
        </div>
        <textarea
          id={bodyId}
          ref={area}
          value={draft.body_md}
          onChange={onBody}
          maxLength={NOTE_BODY_MAX}
          autoFocus={!note}
          placeholder={t('notes.field.bodyPlaceholder')}
          className={cn(selectClass, 'field-sizing-content h-auto min-h-56 resize-none py-3 leading-relaxed')}
        />
        {draft.body_md.length >= NOTE_BODY_MAX ? (
          <p role="alert" className="text-sm font-medium text-destructive">
            {t('notes.save.tooLong')}
          </p>
        ) : null}
      </div>

      <TagField tags={draft.tags} known={knownTags} onChange={(tags) => change({ tags })} />

      {note ? (
        <Button
          variant="ghost"
          className="-ml-3 self-start text-destructive"
          onClick={() => {
            void (async () => {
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
