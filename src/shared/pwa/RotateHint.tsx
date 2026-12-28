import { useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { RotateCcwSquare } from 'lucide-react';
import { t } from '@/shared/i18n';
import { device } from '@/shared/lib/device';
import { heldSideways } from './orientation';

function subscribe(listener: () => void): () => void {
  const own = window.screen.orientation as ScreenOrientation | undefined;
  own?.addEventListener?.('change', listener);
  window.addEventListener('orientationchange', listener);
  return () => {
    own?.removeEventListener?.('change', listener);
    window.removeEventListener('orientationchange', listener);
  };
}

/**
 * Am Handy läuft die App nur hochkant (Wunsch vom 2026-12-26). Installiert auf Android sperrt das Manifest das Drehen. Im Browser-Tab und auf dem
 * iPhone geht das nicht, dort liegt quer dieser Hinweis über der App. Sie läuft darunter weiter, nichts Getipptes geht verloren.
 */
export function RotateHint() {
  const sideways = useSyncExternalStore(subscribe, () => device() === 'phone' && heldSideways(window));
  if (!sideways) return null;
  return createPortal(
    <div
      role="alert"
      // Ein offenes Blatt darunter darf den Tipp nicht als „daneben“ verstehen und zugehen
      onPointerDown={(event) => event.stopPropagation()}
      className="pointer-events-auto fixed inset-0 z-[100] flex flex-col items-center justify-center gap-3 bg-background p-6 text-center"
    >
      <RotateCcwSquare aria-hidden className="size-12 text-primary" strokeWidth={1.6} />
      <p className="text-xl font-semibold">{t('rotate.title')}</p>
      <p className="text-muted-foreground">{t('rotate.text')}</p>
    </div>,
    document.body,
  );
}
