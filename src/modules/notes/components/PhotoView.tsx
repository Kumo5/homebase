import { X } from 'lucide-react';
import { NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from '@tiptap/react';
import { t } from '@/shared/i18n';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import { notify } from '@/shared/ui/notify';
import { Photo } from '../rich/photo';
import { PhotoImage } from './NotePhoto';

/** Foto im Textfeld, mit Knopf zum Entfernen */
function PhotoView({ node, editor, selected, deleteNode }: NodeViewProps) {
  function remove() {
    deleteNode();
    const after = editor.state.doc;
    notify.undo(t('notes.photo.removed'), () => {
      if (editor.isDestroyed) return;
      // Nach weiteren Änderungen nähme „Rückgängig“ etwas anderes zurück
      if (editor.state.doc.eq(after)) editor.commands.undo();
      else notify.important(t('notes.table.undoLate'));
    });
  }
  return (
    <NodeViewWrapper className="my-2">
      {/* Ein Tipp aufs Foto soll es nicht markieren: Mit der Tastatur wäre es sonst schnell ersetzt */}
      <div className={cn('relative w-fit max-w-full rounded-xl', selected && 'ring-3 ring-ring')} onMouseDown={(e) => e.preventDefault()}>
        <PhotoImage path={node.attrs.path as string} alt={(node.attrs.alt as string) || t('notes.photo')} />
        <Button type="button" variant="secondary" size="icon" className="absolute top-2 right-2 shadow-float" aria-label={t('notes.photo.remove')} title={t('notes.photo.remove')} onClick={remove}>
          <X aria-hidden />
        </Button>
      </div>
    </NodeViewWrapper>
  );
}

export const PhotoWithView = Photo.extend({
  addNodeView: () => ReactNodeViewRenderer(PhotoView, { stopEvent: () => true }),
});
