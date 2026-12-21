import { useState } from 'react';
import { LogOut, UserX } from 'lucide-react';
import { countPending } from '@/shared/db/database';
import { t } from '@/shared/i18n';
import { useData } from '@/shared/sync/DataProvider';
import { Button } from '@/shared/ui/button';
import { ConfirmDialog } from '@/shared/ui/confirm-dialog';
import { DeleteAccountDialog } from './DeleteAccountDialog';

/**
 * Konto: angemeldete Adresse, Abmelden und Konto löschen. Vor dem Abmelden wird noch einmal synchronisiert.
 * Bleiben Änderungen übrig, warnt die App (docs/SYNC.md, Abschnitt 8).
 */
export function AccountSection() {
  const { email, db, syncNow, logout } = useData();
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState(0);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);

  async function onLogout() {
    setBusy(true);
    try {
      if (navigator.onLine) await syncNow();
      const left = await countPending(db);
      if (left > 0) {
        setPending(left);
        setConfirmOpen(true);
        return;
      }
      await logout();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <p className="text-muted-foreground">{t('settings.account.text', { email: email ?? '' })}</p>
      <p className="text-sm text-muted-foreground">{t('settings.account.logoutHint')}</p>
      <div>
        <Button variant="outline" onClick={() => void onLogout()} disabled={busy}>
          <LogOut data-icon="inline-start" aria-hidden />
          {t('settings.account.logout')}
        </Button>
      </div>
      <p className="pt-3 text-sm text-muted-foreground">{t('deleteAccount.hint')}</p>
      <div>
        <Button variant="outline" className="text-destructive" onClick={() => setDeleteOpen(true)} disabled={busy}>
          <UserX data-icon="inline-start" aria-hidden />
          {t('deleteAccount.open')}
        </Button>
      </div>
      <DeleteAccountDialog open={deleteOpen} onOpenChange={setDeleteOpen} />
      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title={t('logout.pending.title')}
        description={t('logout.pending.text', { count: pending })}
        confirmLabel={t('logout.pending.confirm')}
        destructive
        onConfirm={() => void logout()}
      />
    </div>
  );
}
