import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { Maximize2, MoveDiagonal2, X } from 'lucide-react';
import { NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from '@tiptap/react';
import { ImageViewer } from '@/shared/files/ImageViewer';
import { useImage } from '@/shared/files/useImage';
import { t } from '@/shared/i18n';
import { useHistoryOverlay } from '@/shared/lib/useHistoryOverlay';
import { useMediaQuery } from '@/shared/lib/useMediaQuery';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import { notify } from '@/shared/ui/notify';
import { PHOTO_WIDTH_MIN, photoSize, snapWidth, withPhotoWidth } from '../data/photoText';
import { Photo } from '../rich/photo';
import { PhotoImage } from './NotePhoto';

const SIZES = [
  { width: 25, text: 'notes.photo.size.small' },
  { width: 50, text: 'notes.photo.size.medium' },
  { width: 75, text: 'notes.photo.size.large' },
  { width: 100, text: 'notes.photo.size.full' },
  { width: null, text: 'notes.photo.size.auto' },
] as const;

/** Bis zu dieser Breite steht das × neben dem Foto, sonst verdeckte es am Handy das halbe Bild */
const NARROW = 40;

/**
 * Foto im Textfeld. Ein Tipp zeigt Größen und „Vollbild“, am PC und iPad gibt es dazu den Griff an der Ecke. Das ist
 * bewusst keine Auswahl im Editor: Einfügen oder die Löschtaste träfen sonst das Foto, und am Handy ginge die Tastatur auf.
 */
function PhotoView({ node, editor, selected, deleteNode, updateAttributes }: NodeViewProps) {
  const path = node.attrs.path as string;
  const alt = node.attrs.alt as string;
  const { label, width } = photoSize(alt);
  const wrapper = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [dragged, setDragged] = useState<number | null>(null);
  const drag = useRef<{ id: number; x: number; width: number; next: number | null } | null>(null);
  const bar = useRef<HTMLDivElement>(null);
  const viewer = useHistoryOverlay(`edit-photo-${useId()}-${path}`);
  /** Ab hier ist Platz für den Griff, auch auf dem kleinen iPad hochkant */
  const hasHandle = useMediaQuery('(min-width: 700px)');
  const url = useImage(path);
  /** Angezeigte Breite; der Platzhalter eines noch nicht geladenen Fotos braucht Platz für seinen Text */
  const shown = url ? (dragged ?? width) : null;

  const handle = hasHandle && url !== null;

  // Verschwindet der Griff mitten im Ziehen (Gerät gedreht), kommt kein Loslassen mehr an
  useEffect(() => {
    if (handle) return;
    drag.current = null;
    setDragged(null);
  }, [handle]);

  // Unter einem hohen Foto oder nach dem Verkleinern lägen die Knöpfe sonst außerhalb des Bildschirms
  useLayoutEffect(() => {
    if (open) bar.current?.scrollIntoView({ block: 'nearest' });
  }, [open, width]);

  // Tipp woanders hin schließt. „click“ und nicht „pointerdown“: Sonst rutschte das Ziel unter dem Finger weg
  useEffect(() => {
    if (!open || viewer.open) return;
    const outside = (event: Event) => {
      if (!wrapper.current?.contains(event.target as globalThis.Node)) setOpen(false);
    };
    document.addEventListener('click', outside, true);
    return () => document.removeEventListener('click', outside, true);
  }, [open, viewer.open]);

  function resize(next: number | null) {
    if (next !== width) updateAttributes({ alt: withPhotoWidth(alt || t('notes.photo'), next) });
  }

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

  const room = () => wrapper.current?.clientWidth || 1;
  /** Breite, wie sie gerade zu sehen ist, auch bei „Automatisch“ */
  const visible = () => ((frame.current?.offsetWidth ?? 0) / room()) * 100;

  function dragStart(event: PointerEvent<HTMLButtonElement>) {
    if (event.button !== 0 || drag.current) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { id: event.pointerId, x: event.clientX, width: frame.current?.offsetWidth ?? 0, next: null };
  }
  function dragMove(event: PointerEvent) {
    const now = drag.current;
    if (now?.id !== event.pointerId) return;
    const moved = event.clientX - now.x;
    if (now.next === null && Math.abs(moved) <= 4) return;
    now.next = snapWidth(((now.width + moved) / room()) * 100);
    setDragged(now.next);
  }
  function dragEnd(event: PointerEvent) {
    const now = drag.current;
    if (now?.id !== event.pointerId) return;
    drag.current = null;
    // Gespeichert wird einmal, beim Loslassen
    if (now.next !== null && event.type === 'pointerup') resize(now.next);
    setDragged(null);
  }
  function dragKey(event: KeyboardEvent) {
    const step = { ArrowRight: 5, ArrowUp: 5, ArrowLeft: -5, ArrowDown: -5 }[event.key];
    if (!step) return;
    event.preventDefault();
    resize(snapWidth((width ?? visible()) + step));
  }

  return (
    <NodeViewWrapper ref={wrapper} className="my-2">
      {/* Ein Tipp aufs Foto soll es nicht markieren: Mit der Tastatur wäre es sonst schnell ersetzt */}
      <div onMouseDown={(e) => e.preventDefault()}>
        <div
          ref={frame}
          style={shown ? { width: `${shown}%` } : undefined}
          className={cn('relative max-w-full rounded-xl', !shown && 'w-fit', (selected || open || dragged !== null) && 'ring-3 ring-ring')}
        >
          <button
            type="button"
            aria-expanded={open}
            aria-label={t('notes.photo.options')}
            onClick={() => setOpen(!open)}
            className="block w-full rounded-xl focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
          >
            <PhotoImage url={url} alt={label || t('notes.photo')} sized={shown !== null} />
          </button>
          <Button type="button" variant="secondary" size="icon" className={cn('absolute', shown !== null && shown <= NARROW ? 'top-0 left-full ml-2' : 'top-2 right-2 shadow-float')} aria-label={t('notes.photo.remove')} title={t('notes.photo.remove')} onClick={remove}>
            <X aria-hidden />
          </Button>
          {!handle ? null : (
            <Button
              type="button"
              variant="secondary"
              size="icon"
              role="slider"
              aria-label={t('notes.photo.size')}
              aria-valuemin={PHOTO_WIDTH_MIN}
              aria-valuemax={100}
              aria-valuenow={shown ?? 100}
              aria-valuetext={shown ? t('notes.photo.size.percent', { percent: shown }) : t('notes.photo.size.auto')}
              title={t('notes.photo.drag')}
              className="absolute right-2 bottom-2 cursor-nwse-resize touch-none shadow-float"
              onPointerDown={dragStart}
              onPointerMove={dragMove}
              onPointerUp={dragEnd}
              onPointerCancel={dragEnd}
              onKeyDown={dragKey}
            >
              <MoveDiagonal2 aria-hidden />
            </Button>
          )}
          {dragged !== null ? (
            <span aria-hidden className="absolute bottom-2 left-2 rounded-lg bg-popover px-2 py-1 text-sm text-popover-foreground tabular-nums shadow-float">
              {t('notes.photo.size.percent', { percent: dragged })}
            </span>
          ) : null}
        </div>
        {open ? (
          <div ref={bar} role="toolbar" aria-label={t('notes.photo.size')} className="mt-2 scroll-mt-24 scroll-mb-28 grid max-w-xl grid-cols-3 gap-1 leading-normal sm:grid-cols-6">
            {SIZES.map((size) => (
              <Button
                key={size.text}
                type="button"
                variant={width === size.width ? 'default' : 'outline'}
                aria-pressed={width === size.width}
                className="px-1 text-sm"
                onClick={() => resize(size.width)}
              >
                {t(size.text)}
              </Button>
            ))}
            <Button type="button" variant="outline" className="gap-1 px-1 text-sm" onClick={viewer.show}>
              <Maximize2 aria-hidden className="size-4 max-sm:hidden" />
              {t('notes.photo.view')}
            </Button>
          </div>
        ) : null}
      </div>
      <ImageViewer open={viewer.open} path={path} name={label || t('notes.photo')} missing={t('notes.photo.missing')} onClose={viewer.hide} />
    </NodeViewWrapper>
  );
}

export const PhotoWithView = Photo.extend({
  addNodeView: () => ReactNodeViewRenderer(PhotoView, { stopEvent: () => true }),
});
