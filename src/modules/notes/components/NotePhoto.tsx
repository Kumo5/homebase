import { useId } from 'react';
import { ImageIcon } from 'lucide-react';
import { ImageViewer } from '@/shared/files/ImageViewer';
import { useImage } from '@/shared/files/useImage';
import { t } from '@/shared/i18n';
import { useHistoryOverlay } from '@/shared/lib/useHistoryOverlay';
import { cn } from '@/shared/lib/utils';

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
  const viewer = useHistoryOverlay(`photo-${useId()}-${path}`);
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
      <ImageViewer open={viewer.open} path={path} name={alt || t('notes.photo')} missing={t('notes.photo.missing')} onClose={viewer.hide} />
    </>
  );
}
