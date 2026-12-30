import { useMemo } from 'react';
import { t } from '@/shared/i18n';
import type { WidgetProps } from '@/shared/modules/types';
import { WidgetColumns, WidgetList } from '@/shared/ui/home-widget';
import { useNotes } from '../data/hooks';
import { rawColor } from '../data/colors';
import { preview, tileNotes } from '../data/views';
import { colorName } from './NoteColors';

/** Widget „Notizen“: angeheftete, bewusst nur die Titel; Groß auch mit dem Anfang des Textes */
export default function NotesWidget({ size }: WidgetProps) {
  const data = useNotes();
  const rows = useMemo(
    () => data && tileNotes(data.notes).map((n) => ({ key: n.id, text: n.title, sub: size === 'large' ? preview(n) : null, private: n.visibility === 'private' && t('notes.private'), dot: !rawColor(n.color) ? null : { color: rawColor(n.color)!, label: t('notes.color.is', { color: colorName(n.color!) }) } })),
    [data, size],
  );
  if (!rows) return null;
  return size === 'widget' ? <WidgetList items={rows} empty={t('notes.tile.none')} /> : <WidgetColumns items={rows} empty={t('notes.tile.none')} />;
}
