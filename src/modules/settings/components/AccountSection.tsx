import { useState } from 'react';
import { LogOut } from 'lucide-react';
import { t } from '@/shared/i18n';
import { useData } from '@/shared/sync/DataProvider';
import { Button } from '@/shared/ui/button';
import { ConfirmDialog } from '@/shared/ui/confirm-dialog';

/**
 * Konto: angemeldete Adresse und Abmelden. Vor dem Abmelden wird noch einmal synchronisiert.
 * Bleiben Änderungen übrig, warnt die App (docs/SYNC.md, Abschnitt 8).
 */
export function AccountSection() {
  const { email, db, syncNow, logout } = useData();
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState(0);
  const [confirmOpen, setConfirmOpen] = useState(false);

  async function onLogout() {
    setBusy(true);
    try {
      if (navigator.onLine) await syncNow();
      const left = await db._outbox.count();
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
