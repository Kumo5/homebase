import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router';
import { Check, NotebookPen, Plus, Search, X } from 'lucide-react';
import { selectClass } from '@/shared/catalog/ItemFields';
import { t } from '@/shared/i18n';
import { useToday } from '@/shared/lib/useToday';
import { cn } from '@/shared/lib/utils';
import { useData } from '@/shared/sync/DataProvider';
import { Button } from '@/shared/ui/button';
import { EmptyState } from '@/shared/ui/empty-state';
import { LoadingScreen } from '@/shared/ui/loading-screen';
import { notify } from '@/shared/ui/notify';
import { PageHeader } from '@/shared/ui/page-header';
import { ReadOnlyNotice } from '@/shared/ui/read-only-notice';
import { useNoteMenu } from '../components/NoteMenu';
import { NoteEditor } from '../components/NoteEditor';
import { NoteList } from '../components/NoteList';
import { NoteReader } from '../components/NoteReader';
import { showError, useNotes } from '../data/hooks';
import { deleteNote, restoreNote } from '../data/repository';
import type { NoteRow } from '../data/tables';
import { allTags, hasTag, searchNotes } from '../data/views';

export default function NotesPage() {
  const { householdId } = useData();
  // Beim Haushaltswechsel beginnt die Seite frisch (Suche, offener Entwurf)
  return <NotesContent key={householdId} />;
}

const NO_NOTES: NoteRow[] = [];

/**
 * Adressen: `?notiz=<id>` lesen, `&modus=bearbeiten` schreiben, `&modus=neu` neue Notiz (die ID steht dann schon fest),
 * `?stichwort=<tag>` Filter, einmalig `?neu=notiz` (Kachel).
 */
function NotesContent() {
  const { db, userId, householdId, households, canWrite } = useData();
  const data = useNotes();
  const today = useToday();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const from = (useLocation().state as { from?: string } | null)?.from;
  const [query, setQuery] = useState('');

  const id = params.get('notiz');
  const mode = params.get('modus');
  const wantsNew = params.get('neu') === 'notiz';
  const household = households.find((h) => h.id === householdId);

  useEffect(() => {
    if (!wantsNew) return;
    setParams(canWrite ? { notiz: crypto.randomUUID(), modus: 'neu' } : {}, { replace: true });
  }, [wantsNew, canWrite, setParams]);

  // Selbst gelöscht oder umgezogen: Führt die Zurück-Taste noch dorthin, geht es gleich in die Übersicht
  const writing = useRef<string | null>(null);
  const retired = useRef(new Set<string>());
  const isRetired = Boolean(id && data && retired.current.has(id) && !data.notes.some((n) => n.id === id));
  useEffect(() => {
    if (isRetired) setParams({}, { replace: true });
  }, [isRetired, setParams]);

  // Eine Notiz beginnt oben, auch beim Wechsel zwischen Lesen und Schreiben; zurück in der Übersicht steht man wieder da, wo man war
  const listScroll = useRef(0);
  const shown = useRef<string | null>(null);
  const place = id ? `${id} ${mode ?? ''}` : null;
  useEffect(() => {
    if (!data || shown.current === place) return;
    window.scrollTo(0, place ? 0 : listScroll.current);
    shown.current = place;
  }, [place, data]);
  useEffect(() => {
    if (id) return;
    const remember = () => {
      if (!shown.current) listScroll.current = window.scrollY;
    };
    window.addEventListener('scroll', remember, { passive: true });
    return () => window.removeEventListener('scroll', remember);
  }, [id]);

  const menu = useNoteMenu(data?.notes ?? NO_NOTES, (note) => void remove(note));

  if (!data || !mode) writing.current = null;
  if (!data || wantsNew || isRetired) return <LoadingScreen label={t('module.notes')} />;

  const toList = () => (from === 'liste' || from === 'suche' ? navigate(-1) : setParams({}, { replace: true }));
  const startNew = () => setParams({ notiz: crypto.randomUUID(), modus: 'neu' }, { state: { from: 'liste' } });

  async function remove(note: NoteRow): Promise<boolean> {
    retired.current.add(note.id);
    try {
      await deleteNote(db, { userId, householdId }, note.id);
    } catch (error) {
      retired.current.delete(note.id);
      showError(error, 'Notiz löschen');
      return false;
    }
    if (id) setParams({}, { replace: true });
    notify.undo(t('notes.deleted', { title: note.title }), () => {
      restoreNote(db, note.id).catch((e: unknown) => showError(e, 'Notiz wiederherstellen'));
    });
    return true;
  }

  if (id) {
    const note = data.notes.find((n) => n.id === id);
    // Löscht jemand anders die Notiz, während hier geschrieben, gezeichnet oder aufgenommen wird, bleibt der Editor stehen (saveContent
    // macht daraus dann eine eigene Notiz)
    if (canWrite && (mode === 'neu' || (mode === 'bearbeiten' && (note || writing.current === id)))) {
      writing.current = id;
      return (
        <NoteEditor
          key={id}
          id={id}
          note={note}
          canChooseVisibility={!household?.personal}
          knownTags={allTags(data.notes)}
          onDone={(exists) => {
            if (!exists) void toList();
            else if (from === 'lesen') void navigate(-1);
            else setParams({ notiz: id }, { replace: true, state: { from } });
          }}
          onMoved={(newId) => {
            retired.current.add(id);
            setParams({ notiz: newId, modus: 'bearbeiten' }, { replace: true });
          }}
          onDelete={remove}
        />
      );
    }
    if (!note) {
      return (
        <>
          <PageHeader title={t('module.notes')} />
          <div className="flex pc:max-w-3xl flex-wrap items-center gap-x-3 gap-y-1 rounded-xl bg-muted px-4 py-3" role="status">
            <p className="flex-1 basis-48 text-muted-foreground">{t('notes.error.gone')}</p>
            <Button variant="ghost" className="-mr-2" onClick={() => setParams({}, { replace: true })}>
              {t('notes.back')}
            </Button>
          </div>
        </>
      );
    }
    return (
      <NoteReader
        note={note}
        creatorName={note.created_by === userId ? null : (data.creators.get(note.created_by) ?? t('members.former'))}
        shared={!household?.personal}
        fromSearch={from === 'suche'}
        onBack={() => void toList()}
        onEdit={() => setParams({ notiz: id, modus: 'bearbeiten' }, { state: { from: 'lesen' } })}
        onDelete={() => void remove(note)}
        onTag={(tag) => setParams({ stichwort: tag })}
      />
    );
  }

  const tags = allTags(data.notes);
  const wantedTag = params.get('stichwort');
  const tag = tags.find((name) => name.toLowerCase() === wantedTag?.toLowerCase()) ?? null;
  const search = query.trim();
  // Gesucht wird in allen Notizen, unabhängig vom Filter: Wer sucht, weiß meist nicht, wo es steht
  const found = search ? searchNotes(data.notes, search) : tag ? data.notes.filter((n) => hasTag(n, tag)) : data.notes;
  const pinned = search ? [] : found.filter((n) => n.pinned);
  const others = search ? found : found.filter((n) => !n.pinned);

  return (
    <>
      <PageHeader
        title={t('module.notes')}
        actions={
          canWrite ? (
            <Button onClick={startNew}>
              <Plus />
              {t('notes.new')}
            </Button>
          ) : undefined
        }
      />
      {menu.element}
      <div className="flex pc:max-w-3xl flex-col gap-4">
        {!canWrite ? <ReadOnlyNotice householdName={household?.name ?? ''} /> : null}
        {data.notes.length ? <SearchField value={query} onChange={setQuery} /> : null}
        {tags.length && !search ? <TagFilter tags={tags} active={tag} onChange={(next) => setParams(next ? { stichwort: next } : {}, { replace: true })} /> : null}

        {pinned.length ? <NoteList title={t('notes.group.pinned')} notes={pinned} today={today} onMenu={canWrite ? menu.open : undefined} /> : null}
        {others.length ? <NoteList title={pinned.length ? t('notes.group.others') : null} notes={others} today={today} onMenu={canWrite ? menu.open : undefined} /> : null}

        {!data.notes.length ? (
          <EmptyState
            icon={NotebookPen}
            accent="notes"
            title={t('notes.first.title')}
            text={canWrite ? t('notes.first.text') : t('guest.emptyText')}
          />
        ) : !found.length ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl bg-muted px-4 py-3" role="status">
            <p className="flex-1 basis-48 text-muted-foreground">{t('notes.search.nothing', { query: search })}</p>
            <Button variant="ghost" className="-mr-2" onClick={() => setQuery('')}>
              {t('notes.search.clear')}
            </Button>
          </div>
        ) : null}
      </div>
    </>
  );
}

function SearchField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return (
    <div className="relative">
      <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-5 -translate-y-1/2 text-mod-notes" />
      <input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-label={t('notes.search.label')}
        placeholder={t('notes.search.placeholder')}
        enterKeyHint="search"
        className={cn(selectClass, 'pr-11 pl-11 [&::-webkit-search-cancel-button]:hidden')}
      />
      {value ? (
        <button
          type="button"
          onClick={() => onChange('')}
          aria-label={t('notes.search.clear')}
          className="absolute top-0 right-0 flex size-11 items-center justify-center rounded-lg text-muted-foreground hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
        >
          <X aria-hidden className="size-4" />
        </button>
      ) : null}
    </div>
  );
}

/** Scrollt am Handy waagrecht wie die Filter der Aufgaben */
function TagFilter({ tags, active, onChange }: { tags: string[]; active: string | null; onChange: (tag: string | null) => void }) {
  return (
    <div
      role="group"
      aria-label={t('notes.filter.label')}
      className="-mx-4 scrollbar-none flex items-center gap-2 overflow-x-auto px-4 pb-1 pc:mx-0 pc:flex-wrap pc:px-0"
    >
      {[null, ...tags].map((tag) => (
        <button
          key={tag ?? ''}
          type="button"
          aria-pressed={active === tag}
          onClick={() => onChange(tag)}
          className={cn(
            'inline-flex h-11 shrink-0 items-center gap-1.5 rounded-full border px-4 text-[15px] font-medium transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none',
            active === tag ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card hover:bg-muted',
          )}
        >
          {active === tag ? <Check aria-hidden className="size-4" /> : null}
          {tag ?? t('notes.filter.all')}
        </button>
      ))}
    </div>
  );
}
