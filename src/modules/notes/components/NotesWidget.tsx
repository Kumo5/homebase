import { useMemo } from 'react';
import { t } from '@/shared/i18n';
import { WidgetList } from '@/shared/ui/home-widget';
import { useNotes } from '../data/hooks';
import { tileNotes } from '../data/views';

/** Widget „Notizen“: angeheftete, bewusst nur die Titel */
export default function NotesWidget() {
  const data = useNotes();
  const rows = useMemo(
    () => data && tileNotes(data.notes).map((n) => ({ key: n.id, text: n.title, private: n.visibility === 'private' && t('notes.private') })),
    [data],
  );
  return rows ? <WidgetList items={rows} empty={t('notes.tile.none')} /> : null;
}
