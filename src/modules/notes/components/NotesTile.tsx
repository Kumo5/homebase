import { NotebookPen, Plus } from 'lucide-react';
import { t } from '@/shared/i18n';
import { useData } from '@/shared/sync/DataProvider';
import { HomeTile, HomeTileSkeleton, TileAction, TileLink, TileLock, TileText } from '@/shared/ui/home-tile';
import { useNotes } from '../data/hooks';
import { tileNotes } from '../data/views';

/** Kachel „Notizen“ (Regel in docs/DESIGN.md): Angeheftetes, Tipp öffnet es. Privates trägt ein Schloss. */
export default function NotesTile() {
  const { canWrite } = useData();
  const data = useNotes();
  if (!data) return <HomeTileSkeleton />;

  return (
    <HomeTile
      title={t('module.notes')}
      icon={NotebookPen}
      accent="notes"
      to="/notizen"
      label={t('notes.tile.pinned')}
      items={tileNotes(data.notes)}
      itemKey={(note) => note.id}
      empty={t('notes.tile.none')}
      more="/notizen"
      footer={
        canWrite ? (
          <TileAction to="/notizen?neu=notiz">
            <Plus aria-hidden className="size-4 text-mod-notes" />
            {t('notes.new')}
          </TileAction>
        ) : null
      }
    >
      {(note) => (
        <TileLink to={`/notizen?notiz=${note.id}`}>
          <TileText>{note.title}</TileText>
          {note.visibility === 'private' ? <TileLock label={t('notes.private')} /> : null}
        </TileLink>
      )}
    </HomeTile>
  );
}
