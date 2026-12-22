import { useId } from 'react';
import { Link } from 'react-router';
import { Lock } from 'lucide-react';
import { t } from '@/shared/i18n';
import { dayLabel, localToday } from '@/shared/lib/days';
import type { NoteRow } from '../data/tables';
import { preview } from '../data/views';

/** Notizen als Liste: Titel, Anfang des Textes, wann geändert, Stichwörter */
export function NoteList({ title, notes, today }: { title: string | null; notes: readonly NoteRow[]; today: string }) {
  const id = useId();
  return (
    <section aria-labelledby={title ? id : undefined} className="flex flex-col gap-2">
      {title ? (
        <h2 id={id} className="px-1 text-sm font-semibold text-muted-foreground">
          {title}
        </h2>
      ) : null}
      <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">
        {notes.map((note) => {
          const text = preview(note);
          return (
            <li key={note.id}>
              <Link
                to={`/notizen?notiz=${note.id}`}
                state={{ from: 'liste' }}
                className="block px-4 py-3 transition-colors hover:bg-muted/60 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none focus-visible:ring-inset"
              >
                <span className="flex items-start gap-2">
                  <span className="min-w-0 flex-1 font-semibold [overflow-wrap:anywhere]">{note.title}</span>
                  {note.visibility === 'private' ? (
                    <>
                      <Lock aria-hidden className="mt-1 size-4 shrink-0 text-muted-foreground" />
                      <span className="sr-only">, {t('notes.private')}</span>
                    </>
                  ) : null}
                </span>
                {text ? <span className="line-clamp-2 text-[15px] text-muted-foreground [overflow-wrap:anywhere]">{text}</span> : null}
                <span className="mt-1 flex flex-wrap gap-x-3 text-sm text-muted-foreground">
                  <span>{dayLabel(localToday(new Date(note.updated_at)), today)}</span>
                  {note.tags.map((tag) => (
                    <span key={tag} className="text-mod-notes">
                      #{tag}
                    </span>
                  ))}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
