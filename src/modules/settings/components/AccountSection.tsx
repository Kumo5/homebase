import { useState } from 'react';
import { KeyRound, LogOut, Mail, MonitorSmartphone, ShieldCheck, UserX } from 'lucide-react';
import { secondFactorCount } from '@/shared/auth/secondFactor';
import { countPending } from '@/shared/db/database';
import { t } from '@/shared/i18n';
import { useData } from '@/shared/sync/DataProvider';
import { ConfirmDialog } from '@/shared/ui/confirm-dialog';
import { DeleteAccountDialog } from './DeleteAccountDialog';
import { GreetingName } from './GreetingName';
import { OtherDevicesDialog } from './OtherDevicesDialog';
import { PasswordDialog } from './PasswordDialog';
import { SettingsRow } from './SettingsGroup';
import { TwoFactorDialog } from './TwoFactorDialog';

/**
 * Konto: angemeldete Adresse, Passwort ändern, andere Geräte abmelden, Abmelden und Konto löschen. Vor dem Abmelden wird noch einmal synchronisiert.
 * Bleiben Änderungen übrig, warnt die App (docs/SYNC.md, Abschnitt 8).
 */
export function AccountSection() {
  const { email, db, syncNow, logout } = useData();
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState(0);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [passwordOpen, setPasswordOpen] = useState(false);
  const [twoFactorOpen, setTwoFactorOpen] = useState(false);
  const [othersOpen, setOthersOpen] = useState(false);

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
    <>
      <GreetingName />
      <SettingsRow icon={Mail} title={t('settings.account.email')} text={email ?? ''} />
      <SettingsRow icon={KeyRound} title={t('password.open')} text={t('password.hint')} onClick={() => setPasswordOpen(true)} disabled={busy} />
      <SettingsRow
        icon={ShieldCheck}
        title={t('twoFactor.title')}
        text={t(secondFactorCount() ? 'twoFactor.row.on' : 'twoFactor.row.off')}
        onClick={() => setTwoFactorOpen(true)}
        disabled={busy}
      />
      <SettingsRow icon={MonitorSmartphone} title={t('otherDevices.open')} text={t('otherDevices.hint')} onClick={() => setOthersOpen(true)} disabled={busy} />
      <SettingsRow icon={LogOut} title={t('settings.account.logout')} text={t('settings.account.logoutHint')} onClick={() => void onLogout()} disabled={busy} />
      <SettingsRow icon={UserX} title={t('deleteAccount.open')} text={t('deleteAccount.hint')} destructive onClick={() => setDeleteOpen(true)} disabled={busy} />
      <PasswordDialog open={passwordOpen} onOpenChange={setPasswordOpen} />
      <TwoFactorDialog open={twoFactorOpen} onOpenChange={setTwoFactorOpen} />
      <OtherDevicesDialog open={othersOpen} onOpenChange={setOthersOpen} />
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
    </>
  );
}
