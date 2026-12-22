import { useId } from 'react';
import { Link } from 'react-router';
import { ChevronRight, Lock, NotebookPen, Plus } from 'lucide-react';
import { t } from '@/shared/i18n';
import { cn } from '@/shared/lib/utils';
import { useData } from '@/shared/sync/DataProvider';
import { ModuleIcon } from '@/shared/ui/module-icon';
import { useNotes } from '../data/hooks';
import { tileNotes } from '../data/views';

const rowLink =
  'flex min-h-11 items-center gap-3 rounded-lg px-3 transition-colors hover:bg-muted/60 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none';

/** Kachel „Notizen“ (Regel in docs/DESIGN.md): bis zu 5 angeheftete, Tipp öffnet sie. Privates trägt ein Schloss. */
export default function NotesTile() {
  const { canWrite } = useData();
  const data = useNotes();
  const titleId = useId();
  if (!data) return <div className="h-32 rounded-2xl border border-border bg-card" aria-hidden />;
  const { notes, more } = tileNotes(data.notes);

  return (
    <section aria-labelledby={titleId} className="flex flex-col gap-1 rounded-2xl border border-border bg-card p-2">
      <Link to="/notizen" className={cn(rowLink, 'group min-h-12 py-1')}>
        <ModuleIcon icon={NotebookPen} accent="notes" size="sm" />
        <span id={titleId} className="flex-1 font-semibold">
          {t('module.notes')}
        </span>
        <ChevronRight aria-hidden className="size-5 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
      </Link>

      {notes.length ? (
        <ul aria-label={t('notes.tile.pinned')} className="flex flex-col border-t border-border pt-1">
          {notes.map((note) => (
            <li key={note.id}>
              <Link to={`/notizen?notiz=${note.id}`} className={rowLink}>
                <span className="min-w-0 flex-1 py-2 [overflow-wrap:anywhere]">{note.title}</span>
                {note.visibility === 'private' ? (
                  <>
                    <Lock aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                    <span className="sr-only">, {t('notes.private')}</span>
                  </>
                ) : null}
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="border-t border-border px-3 pt-3 pb-2 text-sm text-muted-foreground">{t('notes.tile.none')}</p>
      )}

      {more ? <p className="px-3 pb-1 text-sm text-muted-foreground">{t('notes.tile.more')}</p> : null}

      {canWrite ? (
        <div className="flex border-t border-border pt-1">
          <Link to="/notizen?neu=notiz" className={cn(rowLink, 'gap-2 text-sm font-semibold')}>
            <Plus aria-hidden className="size-4 text-mod-notes" />
            {t('notes.new')}
          </Link>
        </div>
      ) : null}
    </section>
  );
}
