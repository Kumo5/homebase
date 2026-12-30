import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, Maximize2, PenLine, Trash2 } from 'lucide-react';
import { NodeViewWrapper, useEditorState, ReactNodeViewRenderer, type NodeViewProps } from '@tiptap/react';
import { ImageViewer } from '@/shared/files/ImageViewer';
import { useImage } from '@/shared/files/useImage';
import { t } from '@/shared/i18n';
import { useHistoryOverlay } from '@/shared/lib/useHistoryOverlay';
import { cn } from '@/shared/lib/utils';
import { isAudioPath, isDrawing, isSmallPhoto, PHOTO_SIZES, photoLook, withPhotoLook, type PhotoLook, type PhotoSide } from '../data/photoText';
import { movePhoto, Photo } from '../rich/photo';
import { NoteAudio } from './AudioPlayer';
import { useDraw } from './noteFiles';
import { PhotoImage, photoPlace } from './NotePhoto';
import { undoRemoval } from './undoRemoval';

const SIZES = [
  { width: PHOTO_SIZES.small, sign: 'S', text: 'notes.photo.size.small' },
  { width: PHOTO_SIZES.medium, sign: 'M', text: 'notes.photo.size.medium' },
  { width: PHOTO_SIZES.full, sign: 'L', text: 'notes.photo.size.full' },
] as const;
const SIDES = [
  { side: 'links', text: 'notes.photo.side.left' },
  { side: 'rechts', text: 'notes.photo.side.right' },
] as const;

/** Knopf der Leiste: unauffällig, aber groß genug zum Treffen */
function BarButton({ label, pressed, disabled, className, onClick, children }: { label: string; pressed?: boolean; disabled?: boolean; className?: string; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={pressed}
      // aria-disabled statt disabled: Der Fokus bleibt auf dem Knopf, wenn es nicht weiter geht
      aria-disabled={disabled}
      title={label}
      onClick={onClick}
      className={cn(
        'flex h-11 min-w-11 flex-1 items-center justify-center rounded-lg text-sm font-semibold transition-colors hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset aria-disabled:opacity-40 [&_svg]:size-[18px]',
        pressed && 'bg-mod-notes/20',
        className,
      )}
    >
      {children}
    </button>
  );
}

/** Foto oder Aufnahme mit dem Baustein darüber oder darunter tauschen */
function MoveButtons({ editor, getPos }: Pick<NodeViewProps, 'editor' | 'getPos'>) {
  const step = (by: -1 | 1) => {
    const at = getPos();
    return at === undefined ? null : movePhoto(editor.state, at, by);
  };
  const free = useEditorState({ editor, selector: () => ({ up: step(-1) !== null, down: step(1) !== null }) });
  const buttons = [
    { by: -1, can: free.up, label: t('notes.photo.up'), icon: ArrowUp },
    { by: 1, can: free.down, label: t('notes.photo.down'), icon: ArrowDown },
  ] as const;
  return buttons.map(({ by, can, label, icon: Icon }) => (
    <BarButton
      key={by}
      label={label}
      disabled={!can}
      onClick={() => {
        const tr = step(by);
        if (tr) editor.view.dispatch(tr);
      }}
    >
      <Icon aria-hidden />
    </BarButton>
  ));
}

/** Aufnahme im Textfeld: abspielen, verschieben, entfernen */
function AudioView({ node, editor, getPos, deleteNode, selected }: NodeViewProps) {
  return (
    <NodeViewWrapper className={cn('clear-both my-2 max-w-md rounded-2xl', selected && 'ring-3 ring-ring')}>
      <NoteAudio path={node.attrs.path as string} alt={node.attrs.alt as string}>
        <div role="toolbar" aria-label={t('notes.audio.toolbar')} className="flex border-t border-border pt-1">
          <MoveButtons editor={editor} getPos={getPos} />
          <BarButton
            label={t('notes.audio.remove')}
            onClick={() => {
              deleteNode();
              undoRemoval(editor, t('notes.audio.removed'));
            }}
          >
            <Trash2 aria-hidden />
          </BarButton>
        </div>
      </NoteAudio>
    </NodeViewWrapper>
  );
}

/**
 * Foto im Textfeld. Ein Tipp zeigt eine schmale Leiste: Größe, Seite, Vollbild, Entfernen. Das ist bewusst keine Auswahl im
 * Editor: Einfügen oder die Löschtaste träfen sonst das Foto, und am Handy ginge die Tastatur auf.
 */
function PhotoView({ node, editor, selected, getPos, deleteNode, updateAttributes }: NodeViewProps) {
  const path = node.attrs.path as string;
  const alt = node.attrs.alt as string;
  const look = photoLook(alt);
  const { label, width, side } = look;
  const wrapper = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const viewer = useHistoryOverlay(`edit-photo-${useId()}-${path}`);
  const url = useImage(path);
  const draw = useDraw();
  const own = isDrawing(alt);
  /** Der Platzhalter eines noch nicht geladenen Fotos braucht Platz für seinen Text */
  const shown = url ? width : null;

  // Unter einem hohen Foto oder nach dem Verkleinern läge die Leiste sonst außerhalb des Bildschirms
  useLayoutEffect(() => {
    if (open) bar.current?.scrollIntoView({ block: 'nearest' });
  }, [open, width, side]);

  // Tipp woanders hin schließt. „click“ und nicht „pointerdown“: Sonst rutschte das Ziel unter dem Finger weg
  useEffect(() => {
    if (!open || viewer.open) return;
    const outside = (event: Event) => {
      if (!wrapper.current?.contains(event.target as globalThis.Node)) setOpen(false);
    };
    document.addEventListener('click', outside, true);
    return () => document.removeEventListener('click', outside, true);
  }, [open, viewer.open]);

  function change(next: PhotoLook) {
    if (next.width !== width || next.side !== side) updateAttributes({ alt: withPhotoLook(alt || t('notes.photo'), next) });
  }
  /** Klein und mittel stehen von sich aus links, damit man gleich daneben schreiben kann */
  function resize(next: number) {
    if (next !== width) change({ width: next, side: next === PHOTO_SIZES.full ? null : (side ?? 'links') });
  }
  /** Noch einmal antippen: wieder ohne Text daneben */
  const align = (next: PhotoSide) => change({ width, side: side === next ? null : next });

  function remove() {
    deleteNode();
    undoRemoval(editor, t('notes.photo.removed'));
  }

  return (
    <NodeViewWrapper ref={wrapper} style={shown ? { width: `${shown}%` } : undefined} className={cn('relative my-2 max-w-full', open && 'z-10', url ? photoPlace(look) : 'clear-both')}>
      {/* Ein Tipp aufs Foto soll es nicht markieren: Mit der Tastatur wäre es sonst schnell ersetzt */}
      <div onMouseDown={(e) => e.preventDefault()}>
        <button
          type="button"
          aria-expanded={open}
          aria-label={t('notes.photo.options')}
          onClick={() => setOpen(!open)}
          className={cn(
            'block max-w-full rounded-xl focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none',
            (shown || !url) && 'w-full',
            (selected || open) && 'ring-3 ring-ring',
          )}
        >
          <PhotoImage url={url} alt={label || t('notes.photo')} sized={shown !== null} />
        </button>
        {open ? (
          <div
            ref={bar}
            role="toolbar"
            aria-label={t('notes.photo.toolbar')}
            // So breit wie nötig, höchstens wie das Textfeld (100cqw)
            className={cn(
              'absolute top-full mt-1.5 flex w-[min(100cqw-1.125rem,15.5rem)] animate-in scroll-mt-24 scroll-mb-28 flex-wrap items-center rounded-xl border border-border bg-popover text-popover-foreground shadow-float duration-150 fade-in-0 zoom-in-95',
              side !== 'rechts' || !shown ? 'left-0' : isSmallPhoto(shown) ? 'right-0' : 'left-0 @xl:right-0 @xl:left-auto',
            )}
          >
            {SIZES.map((size) => (
              <BarButton key={size.sign} label={t(size.text)} pressed={width === size.width} onClick={() => resize(size.width)}>
                <span aria-hidden>{size.sign}</span>
              </BarButton>
            ))}
            {width !== null && width <= PHOTO_SIZES.medium
              ? SIDES.map((s) => (
                  <BarButton key={s.side} label={t(s.text)} pressed={side === s.side} onClick={() => align(s.side)} className={cn(!isSmallPhoto(width) && 'hidden @xl:flex')}>
                    <SideIcon side={s.side} />
                  </BarButton>
                ))
              : null}
            {/* Zweite Reihe: was man mit dem Bild tun kann */}
            <span aria-hidden className="w-full border-t border-border" />
            <MoveButtons editor={editor} getPos={getPos} />
            {url ? (
              <BarButton label={t(own ? 'notes.photo.resume' : 'notes.photo.paint')} onClick={() => draw({ url, path, alt: alt || t('notes.photo'), getPos })}>
                <PenLine aria-hidden />
              </BarButton>
            ) : null}
            <BarButton label={t('notes.photo.view')} onClick={viewer.show}>
              <Maximize2 aria-hidden />
            </BarButton>
            <BarButton label={t('notes.photo.remove')} onClick={remove}>
              <Trash2 aria-hidden />
            </BarButton>
          </div>
        ) : null}
      </div>
      <ImageViewer open={viewer.open} path={path} name={label || t('notes.photo')} missing={t('notes.photo.missing')} onClose={viewer.hide} />
    </NodeViewWrapper>
  );
}

/** Kästchen links oder rechts, daneben Textzeilen */
const SideIcon = ({ side }: { side: PhotoSide }) => (
  <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className={cn(side === 'rechts' && '-scale-x-100')}>
    <rect x="3" y="5" width="8" height="8" rx="1.5" />
    <path d="M15 6h6M15 12h6M3 18h18" />
  </svg>
);

export const PhotoWithView = Photo.extend({
  addNodeView: () => ReactNodeViewRenderer((props: NodeViewProps) => (isAudioPath(props.node.attrs.path as string) ? <AudioView {...props} /> : <PhotoView {...props} />), { stopEvent: () => true }),
});
