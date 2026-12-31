import { ExternalLink, Pencil, Trash2 } from 'lucide-react';
import type { Editor } from '@tiptap/react';
import { t } from '@/shared/i18n';
import { Button } from '@/shared/ui/button';
import { cleanAddress, siteName } from '@/shared/lib/links';
import { removeLink, type LinkRange } from '../rich/link';
import { undoRemoval } from './undoRemoval';

/** Erscheint, solange man in einem Link steht: Ein Tipp beim Schreiben soll nicht gleich die Seite öffnen */
export function LinkBar({ editor, link, onEdit }: { editor: Editor; link: LinkRange; onEdit: () => void }) {
  const keepFocus = { onPointerDown: (e: { preventDefault(): void }) => e.preventDefault(), onMouseDown: (e: { preventDefault(): void }) => e.preventDefault() };
  const address = cleanAddress(link.href);
  return (
    <div role="toolbar" aria-label={t('notes.link')} className="flex flex-wrap items-center gap-1">
      {address ? (
        <Button asChild variant="outline" className="gap-1.5 px-3 text-sm">
          <a href={address} target="_blank" rel="noopener noreferrer" title={siteName(address)} {...keepFocus}>
            <ExternalLink aria-hidden />
            {t('notes.link.open')}
          </a>
        </Button>
      ) : null}
      <Button type="button" variant="outline" className="gap-1.5 px-3 text-sm" {...keepFocus} onClick={onEdit}>
        <Pencil aria-hidden />
        {t('notes.link.edit')}
      </Button>
      <Button
        type="button"
        variant="outline"
        className="gap-1.5 px-3 text-sm"
        {...keepFocus}
        onClick={() => {
          editor.view.dispatch(removeLink(editor.state, link));
          undoRemoval(editor, t('notes.link.removed'));
        }}
      >
        <Trash2 aria-hidden />
        {t('notes.link.remove')}
      </Button>
    </div>
  );
}
