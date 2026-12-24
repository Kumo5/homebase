import { useId } from 'react';
import { ImageIcon } from 'lucide-react';
import { ImageViewer } from '@/shared/files/ImageViewer';
import { useImage } from '@/shared/files/useImage';
import { t } from '@/shared/i18n';
import { useHistoryOverlay } from '@/shared/lib/useHistoryOverlay';
import { cn } from '@/shared/lib/utils';
import { photoSize } from '../data/photoText';

const frame = 'max-h-[70dvh] max-w-full rounded-xl';

/** Foto oder Platzhalter, solange es noch nicht auf diesem Gerät ist */
export function PhotoImage({ url, alt, sized }: { url: string | null; alt: string; /** füllt die gewählte Breite; sonst höchstens 70 % der Bildschirmhöhe */ sized: boolean }) {
  if (url) return <img src={url} alt={alt} draggable={false} className={cn('block', sized ? 'h-auto w-full rounded-xl' : frame)} />;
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
  const { label, width: chosen } = photoSize(alt);
  // Der Platzhalter braucht Platz für seinen Text
  const width = url ? chosen : null;
  const viewer = useHistoryOverlay(`photo-${useId()}-${path}`);
  return (
    <>
      <button
        type="button"
        onClick={viewer.show}
        aria-label={t('notes.photo.show')}
        style={width ? { width: `${width}%` } : undefined}
        className="inline-block max-w-full rounded-xl align-bottom focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
      >
        <PhotoImage url={url} alt={label} sized={width !== null} />
      </button>
      <ImageViewer open={viewer.open} path={path} name={label || t('notes.photo')} missing={t('notes.photo.missing')} onClose={viewer.hide} />
    </>
  );
}
