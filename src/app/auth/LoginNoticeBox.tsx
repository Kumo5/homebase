import { useState, useSyncExternalStore } from 'react';
import { readLoginNotice, removeLeftover, subscribeLoginNotice } from '@/shared/auth/deviceCleanup';
import { reportError } from '@/shared/errors/errors';
import { t } from '@/shared/i18n';
import { Button } from '@/shared/ui/button';
import { ConfirmDialog } from '@/shared/ui/confirm-dialog';

/** Hinweis über dem Anmeldeformular: Konto gelöscht, oder hier liegen noch Daten nach einer beendeten Anmeldung */
export function LoginNoticeBox() {
  const notice = useSyncExternalStore(subscribeLoginNotice, readLoginNotice);
  const [confirmOpen, setConfirmOpen] = useState(false);
  if (!notice) return null;
  return (
    <div role="status" className="flex flex-col items-start gap-3 rounded-xl border border-border bg-card px-4 py-4">
      <p>{t(`loginNotice.${notice}`)}</p>
      {notice === 'leftover' ? (
        <>
          <Button type="button" variant="outline" onClick={() => setConfirmOpen(true)}>
            {t('loginNotice.remove')}
          </Button>
          <ConfirmDialog
            open={confirmOpen}
            onOpenChange={setConfirmOpen}
            title={t('loginNotice.removeTitle')}
            description={t('loginNotice.removeText')}
            confirmLabel={t('loginNotice.remove')}
            destructive
            onConfirm={() => void removeLeftover().catch((error: unknown) => reportError(error, 'Aufräumen'))}
          />
        </>
      ) : null}
    </div>
  );
}
