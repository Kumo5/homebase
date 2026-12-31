import { useMemo } from 'react';
import { t } from '@/shared/i18n';
import { cn } from '@/shared/lib/utils';
import type { WidgetProps } from '@/shared/modules/types';
import { TileLock } from '@/shared/ui/home-tile';
import { WidgetCards, WidgetList } from '@/shared/ui/home-widget';
import { useNotes } from '../data/hooks';
import { noteTint, rawColor } from '../data/colors';
import { preview, tileNotes } from '../data/views';
import { colorName } from './NoteColors';

/** Widget „Notizen“: angeheftete, bewusst nur die Titel; Breit zwei und Groß vier als Zettel mit dem Anfang des Textes */
export default function NotesWidget({ size }: WidgetProps) {
  const data = useNotes();
  const notes = useMemo(() => data && tileNotes(data.notes), [data]);
  const rows = useMemo(
    () => notes?.map((n) => ({ key: n.id, text: n.title, private: n.visibility === 'private' && t('notes.private'), dot: !rawColor(n.color) ? null : { color: rawColor(n.color)!, label: t('notes.color.is', { color: colorName(n.color!) }) } })),
    [notes],
  );
  if (!notes || !rows) return null;
  if (size === 'widget' || !notes.length) return <WidgetList items={rows} empty={t('notes.tile.none')} />;
  return (
    <WidgetCards size={size} items={notes} itemKey={(n) => n.id}>
      {(n) => {
        const tint = noteTint(n.color);
        return (
          <span style={tint.style} className={cn('flex min-h-0 flex-1 flex-col gap-1 overflow-hidden rounded-xl border border-transparent p-3', tint.className ?? 'bg-muted/60')}>
            <span className="flex items-start gap-2">
              <span className="line-clamp-2 min-w-0 flex-1 leading-[22px] font-semibold [overflow-wrap:anywhere]">{n.title}</span>
              {rawColor(n.color) ? <span className="sr-only">, {t('notes.color.is', { color: colorName(n.color!) })}</span> : null}
              {n.visibility === 'private' ? <TileLock label={t('notes.private')} /> : null}
            </span>
            <span className={cn('text-sm leading-5 text-muted-foreground [overflow-wrap:anywhere]', size === 'large' ? 'line-clamp-3' : 'line-clamp-2')}>{preview(n)}</span>
          </span>
        );
      }}
    </WidgetCards>
  );
}
