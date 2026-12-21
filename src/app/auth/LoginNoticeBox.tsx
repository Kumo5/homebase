import { useState, useSyncExternalStore } from 'react';
import { Link } from 'react-router';
import { readLoginNotice, removeLeftover, subscribeLoginNotice, wipeDevice } from '@/shared/auth/deviceCleanup';
import { reportError } from '@/shared/errors/errors';
import { t } from '@/shared/i18n';
import { Button } from '@/shared/ui/button';
import { ConfirmDialog } from '@/shared/ui/confirm-dialog';

/**
 * Hinweis über dem Anmeldeformular: Sitzung abgelaufen (Daten sind noch da, zurück zur App möglich), Konto gelöscht,
 * oder Daten eines anderen Kontos liegen noch hier. Gelöscht wird nur auf Knopfdruck und nach Rückfrage.
 */
export function LoginNoticeBox({ expiredUserId }: { expiredUserId?: string }) {
  const stored = useSyncExternalStore(subscribeLoginNotice, readLoginNotice);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const notice = expiredUserId ? 'expired' : stored;
  if (!notice) return null;

  async function remove() {
    try {
      if (expiredUserId) await wipeDevice(expiredUserId);
      else await removeLeftover();
    } catch (error) {
      reportError(error, 'Aufräumen');
    }
  }

  return (
    <div role="status" className="flex flex-col items-start gap-3 rounded-xl border border-border bg-card px-4 py-4">
      <p>{t(`loginNotice.${notice}`)}</p>
      {notice === 'expired' ? (
        <Button asChild variant="outline">
          <Link to="/">{t('loginNotice.backToApp')}</Link>
        </Button>
      ) : null}
      {notice === 'expired' || notice === 'leftover' ? (
        <>
          <Button type="button" variant="outline" className="text-destructive" onClick={() => setConfirmOpen(true)}>
            {t('loginNotice.remove')}
          </Button>
          <ConfirmDialog
            open={confirmOpen}
            onOpenChange={setConfirmOpen}
            title={t('loginNotice.removeTitle')}
            description={t('loginNotice.removeText')}
            confirmLabel={t('loginNotice.remove')}
            destructive
            onConfirm={() => void remove()}
          />
        </>
      ) : null}
    </div>
  );
}
