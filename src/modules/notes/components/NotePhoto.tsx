import { useId, useLayoutEffect, useRef, useState, type MouseEvent } from 'react';
import { ImageIcon } from 'lucide-react';
import { useImage } from '@/shared/files/useImage';
import { t } from '@/shared/i18n';
import { useHistoryOverlay } from '@/shared/lib/useHistoryOverlay';
import { cn } from '@/shared/lib/utils';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/shared/ui/dialog';

const frame = 'max-h-[70dvh] max-w-full rounded-xl';

/** Foto oder Platzhalter, solange es noch nicht auf diesem Gerät ist */
export function PhotoImage({ path, alt }: { path: string; alt: string }) {
  const url = useImage(path);
  if (url) return <img src={url} alt={alt} draggable={false} className={cn(frame, 'block')} />;
  return (
    <span className="flex min-h-28 w-full items-center gap-3 rounded-xl border border-dashed border-border bg-muted px-4 py-3 text-left text-[15px] leading-normal text-muted-foreground">
      <ImageIcon aria-hidden className="size-6 shrink-0" />
      {t('notes.photo.missing')}
    </span>
  );
}

/** Foto in der Leseansicht: ein Tipp zeigt es bildschirmfüllend, die Zurück-Taste schließt es */
export function NotePhoto({ path, alt }: { path: string; alt: string }) {
  const viewer = useHistoryOverlay(`photo-${useId()}`);
  return (
    <>
      <button
        type="button"
        onClick={viewer.show}
        aria-label={t('notes.photo.show')}
        className="inline-block max-w-full rounded-xl align-bottom focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
      >
        <PhotoImage path={path} alt={alt} />
      </button>
      <Dialog open={viewer.open} onOpenChange={(open) => !open && viewer.hide()}>
        <DialogContent className="flex h-dvh max-w-none flex-col gap-0 rounded-none p-0 pt-[max(3rem,env(safe-area-inset-top))] pb-[env(safe-area-inset-bottom)] sm:max-w-none">
          <DialogTitle className="sr-only">{alt || t('notes.photo')}</DialogTitle>
          <DialogDescription className="sr-only">{t('notes.photo.zoom')}</DialogDescription>
          <Zoomable path={path} alt={alt} />
        </DialogContent>
      </Dialog>
    </>
  );
}

/** Ganz im Bild oder in voller Größe zum Verschieben; vergrößert wird dort, wo man hintippt */
function Zoomable({ path, alt }: { path: string; alt: string }) {
  const url = useImage(path);
  const box = useRef<HTMLDivElement>(null);
  const [spot, setSpot] = useState<{ x: number; y: number } | null>(null);

  useLayoutEffect(() => {
    const el = box.current;
    if (!el || !spot) return;
    el.scrollTo(spot.x * el.scrollWidth - el.clientWidth / 2, spot.y * el.scrollHeight - el.clientHeight / 2);
  }, [spot]);

  function toggle(event: MouseEvent<HTMLButtonElement>) {
    if (spot) return setSpot(null);
    const area = event.currentTarget.getBoundingClientRect();
    // Mit der Tastatur ausgelöst gibt es keine Stelle: dann die Mitte
    const byKey = event.detail === 0;
    setSpot({ x: byKey ? 0.5 : (event.clientX - area.left) / area.width, y: byKey ? 0.5 : (event.clientY - area.top) / area.height });
  }

  return (
    <div ref={box} className="flex min-h-0 flex-1 overflow-auto overscroll-contain">
      {url ? (
        <button
          type="button"
          onClick={toggle}
          aria-pressed={spot !== null}
          aria-label={t('notes.photo.zoom')}
          className={cn('m-auto outline-none focus-visible:ring-3 focus-visible:ring-ring/50', spot ? 'shrink-0 cursor-zoom-out' : 'max-h-full max-w-full cursor-zoom-in')}
        >
          {/* Volle Größe heißt mindestens doppelt so breit wie der Bildschirm, auch bei kleinen Fotos */}
          <img src={url} alt={alt} className={spot ? 'w-[max(200vw,1600px)] max-w-none' : 'max-h-[calc(100dvh-6rem)] max-w-full object-contain'} />
        </button>
      ) : (
        <p className="m-auto max-w-sm p-6 text-center text-muted-foreground">{t('notes.photo.missing')}</p>
      )}
    </div>
  );
}
