import { toast } from 'sonner';
import type { HomebaseDB } from '@/shared/db/database';
import { reportError, toUserMessage } from '@/shared/errors/errors';
import { undoImageChange, type ImageChange } from '@/shared/files/store';
import { t } from '@/shared/i18n';

/** Meldung nach dem Speichern eines Bildes, mit „Rückgängig“ (das alte Bild wird erst später gelöscht) */
export function showImageToast(db: HomebaseDB, change: ImageChange | null, name: string, duration: number) {
  if (!change) return;
  toast(change.current ? t('files.changed', { name }) : t('files.removed', { name }), {
    duration,
    action: {
      label: t('common.undo'),
      onClick: () =>
        undoImageChange(db, change).catch((error: unknown) => {
          reportError(error, 'Bild rückgängig');
          toast.error(toUserMessage(error));
        }),
    },
  });
}
