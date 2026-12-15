import { t } from '@/shared/i18n';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/shared/ui/dialog';
import { useImage } from './useImage';

/** Bild groß anzeigen (Tipp auf ein Vorschaubild). Schließen mit ×, Zurück-Wischen oder außerhalb tippen. */
export function ImageViewer({ path, name, onClose }: { path: string | null; name: string; onClose: () => void }) {
  return (
    <Dialog open={path !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[92dvh] gap-3 overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="[overflow-wrap:anywhere]">{name}</DialogTitle>
          <DialogDescription className="sr-only">{t('files.image')}</DialogDescription>
        </DialogHeader>
        {path ? <LargeImage path={path} name={name} /> : null}
      </DialogContent>
    </Dialog>
  );
}

function LargeImage({ path, name }: { path: string; name: string }) {
  const url = useImage(path);
  if (!url) return <p className="text-sm text-muted-foreground">{t('files.notLoaded')}</p>;
  return <img src={url} alt={name} className="max-h-[70dvh] w-full rounded-xl object-contain" />;
}
