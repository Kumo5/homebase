import type { HomebaseDB } from '@/shared/db/database';
import { reportError, toUserMessage } from '@/shared/errors/errors';
import { undoImageChange, type ImageChange } from '@/shared/files/store';
import { t } from '@/shared/i18n';
import { notify } from '@/shared/ui/notify';

/**
 * Meldung nach dem Entfernen eines Bildes, mit „Rückgängig“ (das alte Bild wird erst später gelöscht).
 * Ein neues oder geändertes Bild sieht man sofort, dafür gibt es keine Meldung.
 */
export function showImageToast(db: HomebaseDB, change: ImageChange | null, name: string) {
  if (!change || change.current) return;
  notify.undo(t('files.removed', { name }), () =>
    undoImageChange(db, change).catch((error: unknown) => {
      reportError(error, 'Bild rückgängig');
      notify.error(toUserMessage(error));
    }),
  );
}
