import { useId } from 'react';
import { ImageIcon } from 'lucide-react';
import { t } from '@/shared/i18n';
import { useHistoryOverlay } from '@/shared/lib/useHistoryOverlay';
import { cn } from '@/shared/lib/utils';
import { ImageViewer } from './ImageViewer';
import { Thumbnail } from './Thumbnail';

/**
 * Vorschaubild als eigener Knopf: Antippen zeigt das Bild bildschirmfüllend. Steht immer NEBEN anderen Knöpfen der
 * Zeile (nie darin), damit ein Tipp aufs Bild weder abhakt noch den Bearbeiten-Dialog öffnet.
 * Solange das Bild noch nicht auf dem Gerät ist, zeigt der Knopf ein Ersatzsymbol.
 */
export function ImageZoomButton({ path, name, className }: { path: string; name: string; className?: string }) {
  // Eigener Schritt im Verlauf: Die Zurück-Taste schließt das Foto, nicht die Seite
  const viewer = useHistoryOverlay(`image-${useId()}-${path}`);
  return (
    <>
      <button
        type="button"
        onClick={viewer.show}
        aria-label={t('files.show', { name })}
        className={cn(
          'flex size-11 shrink-0 items-center justify-center rounded-lg outline-none focus-visible:ring-3 focus-visible:ring-ring/50',
          className,
        )}
      >
        <Thumbnail
          path={path}
          className="size-10"
          fallback={
            <span className="flex size-10 items-center justify-center rounded-lg bg-muted text-muted-foreground">
              <ImageIcon aria-hidden className="size-5" />
            </span>
          }
        />
      </button>
      <ImageViewer open={viewer.open} path={path} name={name} onClose={viewer.hide} />
    </>
  );
}
