import { useId } from 'react';
import { ImageIcon } from 'lucide-react';
import { ImageViewer } from '@/shared/files/ImageViewer';
import { useImage } from '@/shared/files/useImage';
import { t } from '@/shared/i18n';
import { useHistoryOverlay } from '@/shared/lib/useHistoryOverlay';
import { cn } from '@/shared/lib/utils';
import { isDrawing, isSmallPhoto, photoLook, type PhotoLook } from '../data/photoText';

const frame = 'max-h-[70dvh] max-w-full rounded-xl';

/**
 * Klassen dafür, wo ein Foto steht: links oder rechts, der Text läuft daneben weiter. `clear`: Fotos stehen immer untereinander, sonst
 * bliebe am Handy kein Platz für Wörter. Der Block um das Foto braucht es auch, sonst rutschte dessen Text neben das Foto darüber. Der Abstand lässt links noch Aufzählungspunkte zu. Braucht außen einen `@container`.
 */
export function photoPlace({ width, side }: PhotoLook): string {
  if (!width || !side) return 'clear-both';
  if (isSmallPhoto(width)) return cn('clear-both mt-1 mb-2 min-w-32', side === 'links' ? 'float-left mr-5' : 'float-right ml-4');
  return cn('clear-both @xl:mt-1 @xl:mb-2', side === 'links' ? '@xl:float-left @xl:mr-5' : '@xl:float-right @xl:ml-4');
}

/** Foto oder Platzhalter, solange es noch nicht auf diesem Gerät ist */
export function PhotoImage({ url, alt, sized }: { url: string | null; alt: string; /** füllt die gewählte Breite; sonst höchstens 70 % der Bildschirmhöhe */ sized: boolean }) {
  if (url) return <img src={url} alt={alt} draggable={false} className={cn('block', sized ? 'h-auto w-full rounded-xl' : frame, isDrawing(alt) && 'border border-border')} />;
  return (
    <span className="flex min-h-28 w-full items-center gap-3 rounded-xl border border-dashed border-border bg-muted px-4 py-3 text-left text-[15px] leading-normal text-muted-foreground">
      <ImageIcon aria-hidden className="size-6 shrink-0" />
      {t('notes.photo.missing')}
    </span>
  );
}

/** Foto in der Leseansicht: ein Tipp zeigt es bildschirmfüllend, die Zurück-Taste schließt es */
export function NotePhoto({ path, alt }: { path: string; alt: string }) {
  const url = useImage(path);
  const look = photoLook(alt);
  const { label } = look;
  // Der Platzhalter braucht Platz für seinen Text
  const width = url ? look.width : null;
  const viewer = useHistoryOverlay(`photo-${useId()}-${path}`);
  return (
    <>
      <button
        type="button"
        data-note-photo
        onClick={viewer.show}
        aria-label={t('notes.photo.show')}
        style={width ? { width: `${width}%` } : undefined}
        className={cn('inline-block max-w-full rounded-xl align-bottom focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none', url ? photoPlace(look) : 'clear-both')}
      >
        <PhotoImage url={url} alt={label} sized={width !== null} />
      </button>
      <ImageViewer open={viewer.open} path={path} name={label || t('notes.photo')} missing={t('notes.photo.missing')} onClose={viewer.hide} />
    </>
  );
}
