import { useId, useRef } from 'react';
import { Link } from 'react-router';
import { Lock } from 'lucide-react';
import { t } from '@/shared/i18n';
import { dayLabel, localToday } from '@/shared/lib/days';
import { cn } from '@/shared/lib/utils';
import { useHoldDrag } from '@/shared/ui/useHoldDrag';
import { noteTint, rawColor } from '../data/colors';
import type { NoteRow } from '../data/tables';
import { preview } from '../data/views';
import { colorName } from './NoteColors';

const nothing = () => undefined;

/** Notizen als Karten: Titel, Anfang des Textes, wann geändert, Stichwörter. Langes Drücken öffnet das Menü; `onMenu` fehlt bei Gästen. */
export function NoteList({ title, notes, today, onMenu }: { title: string | null; notes: readonly NoteRow[]; today: string; onMenu?: (id: string, cell: Element | null) => void }) {
  const id = useId();
  const list = useRef<HTMLUListElement>(null);
  const cell = (noteId: string) => list.current?.querySelector(`[data-area="${noteId}"]`) ?? null;
  // Wie auf der Startseite: Scrollen und kurzes Antippen bleiben, wie sie sind. Verschoben wird hier nichts.
  useHoldDrag({
    grid: list,
    editing: false,
    onLongPress: (noteId) => {
      onMenu?.(noteId, cell(noteId));
      return Boolean(onMenu);
    },
    onMove: nothing,
    onDrop: nothing,
    onCancel: nothing,
  });
  return (
    <section aria-labelledby={title ? id : undefined} className="flex flex-col gap-2">
      {title ? (
        <h2 id={id} className="px-1 text-sm font-semibold text-muted-foreground">
          {title}
        </h2>
      ) : null}
      <ul ref={list} className="flex flex-col gap-2.5 select-none [-webkit-touch-callout:none]">
        {notes.map((note) => {
          const text = preview(note);
          const tint = noteTint(note.color);
          return (
            <li
              key={note.id}
              data-area={onMenu ? note.id : undefined}
              // Rechtsklick am PC; nach langem Drücken ist das Menü schon offen
              onContextMenu={(e) => {
                if (e.defaultPrevented || !onMenu) return;
                e.preventDefault();
                onMenu(note.id, e.currentTarget);
              }}
              className="transition-transform duration-300 data-press:scale-[.98]"
            >
              <Link
                to={`/notizen?notiz=${note.id}`}
                state={{ from: 'liste' }}
                draggable={false}
                style={tint.style}
                className={cn(
                  'block rounded-2xl border border-border bg-card px-4 py-3 transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none',
                  tint.className ?? 'hover:bg-muted/60',
                )}
              >
                <span className="flex items-start gap-2">
                  <span className="min-w-0 flex-1 font-semibold [overflow-wrap:anywhere]">{note.title}</span>
                  {rawColor(note.color) ? <span className="sr-only">, {t('notes.color.is', { color: colorName(note.color!) })}</span> : null}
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
