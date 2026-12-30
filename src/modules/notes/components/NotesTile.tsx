import { NotebookPen, Plus } from 'lucide-react';
import { t } from '@/shared/i18n';
import { useData } from '@/shared/sync/DataProvider';
import type { TileProps } from '@/shared/modules/types';
import { HomeTile, HomeTileSkeleton, TileAction, TileCard, TileCards, TileFrame, TileLink, TileLock, TileNote, TileText } from '@/shared/ui/home-tile';
import { useNotes } from '../data/hooks';
import { cn } from '@/shared/lib/utils';
import { noteTint, rawColor } from '../data/colors';
import { preview, tileNotes } from '../data/views';
import { colorName, NoteDot } from './NoteColors';

/** Kachel „Notizen“ (Regel in docs/DESIGN.md): Angeheftetes, Tipp öffnet es. Privates trägt ein Schloss. Breit und Groß zeigen auch den Anfang des Textes. */
export default function NotesTile({ size }: TileProps) {
  const { canWrite } = useData();
  const data = useNotes();
  if (!data) return <HomeTileSkeleton size={size} />;

  const notes = tileNotes(data.notes);
  const room = size === 'large' ? 6 : 3;
  const head = {
    title: t('module.notes'),
    icon: NotebookPen,
    accent: 'notes',
    to: '/notizen',
    footer: (
      <>
        {canWrite ? (
          <TileAction to="/notizen?neu=notiz">
            <Plus aria-hidden className="size-4 text-mod-notes" />
            {t('notes.new')}
          </TileAction>
        ) : null}
        {size !== 'small' && notes.length > room ? (
          <TileAction to="/notizen" className="ml-auto text-muted-foreground">
            {t('tile.more', { count: notes.length - room })}
          </TileAction>
        ) : null}
      </>
    ),
  } as const;

  if (size !== 'small') {
    return (
      <TileFrame {...head} size={size}>
        {notes.length ? (
          <TileCards size={size} label={t('notes.tile.pinned')} items={notes} itemKey={(note) => note.id}>
            {(note) => (
              <TileCard to={`/notizen?notiz=${note.id}`} style={noteTint(note.color).style} className={cn('gap-2 p-4', noteTint(note.color).className)}>
                <span className="flex items-start gap-2">
                  <span className="line-clamp-2 min-w-0 flex-1 leading-[22px] font-semibold [overflow-wrap:anywhere]">{note.title}</span>
                  {rawColor(note.color) ? <span className="sr-only">, {t('notes.color.is', { color: colorName(note.color!) })}</span> : null}
                  {note.visibility === 'private' ? <TileLock label={t('notes.private')} /> : null}
                </span>
                <span className={cn('text-sm leading-5 text-muted-foreground [overflow-wrap:anywhere]', size === 'large' ? 'line-clamp-8' : 'line-clamp-5')}>{preview(note)}</span>
              </TileCard>
            )}
          </TileCards>
        ) : (
          <TileNote>{t('notes.tile.none')}</TileNote>
        )}
      </TileFrame>
    );
  }

  return (
    <HomeTile {...head} label={t('notes.tile.pinned')} items={notes} itemKey={(note) => note.id} empty={t('notes.tile.none')} more="/notizen">
      {(note) => (
        <TileLink to={`/notizen?notiz=${note.id}`}>
          <NoteDot color={note.color} />
          <TileText>{note.title}</TileText>
          {note.visibility === 'private' ? <TileLock label={t('notes.private')} /> : null}
        </TileLink>
      )}
    </HomeTile>
  );
}
