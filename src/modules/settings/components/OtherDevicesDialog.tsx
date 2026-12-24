import { useState } from 'react';
import { authErrorMessage } from '@/shared/auth/auth';
import { signOutOtherDevices } from '@/shared/auth/password';
import { t } from '@/shared/i18n';
import { Button } from '@/shared/ui/button';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/shared/ui/dialog';

/** „Andere Geräte abmelden“: sagt vorher, was es bewirkt und was nicht, und danach, ob es geklappt hat. */
export function OtherDevicesDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const [busy, setBusy] = useState(false);
  return (
    <Dialog open={open} onOpenChange={(next) => (busy ? undefined : onOpenChange(next))}>
      <DialogContent showCloseButton={false} className="max-h-[calc(100dvh-2rem)] overflow-y-auto">
        {open ? <Content busy={busy} setBusy={setBusy} /> : null}
      </DialogContent>
    </Dialog>
  );
}

function Content({ busy, setBusy }: { busy: boolean; setBusy: (busy: boolean) => void }) {
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run() {
    setBusy(true);
    setError(null);
    try {
      await signOutOtherDevices();
      setDone(true);
    } catch (e) {
      setError(authErrorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-w-0 flex-col gap-5" aria-busy={busy}>
      <DialogHeader>
        <DialogTitle>{t(done ? 'otherDevices.done.title' : 'otherDevices.title')}</DialogTitle>
        <DialogDescription>{t(done ? 'otherDevices.done.text' : 'otherDevices.text')}</DialogDescription>
      </DialogHeader>
      {done ? null : <p className="text-[15px] text-muted-foreground">{t('otherDevices.advice')}</p>}
      {error ? (
        <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2.5 text-[15px] text-destructive">
          {error}
        </p>
      ) : null}
      <DialogFooter>
        <DialogClose asChild>
          <Button variant={done ? 'default' : 'outline'} disabled={busy}>
            {t(done ? 'common.close' : 'common.cancel')}
          </Button>
        </DialogClose>
        {done ? null : (
          <Button onClick={() => void run()} disabled={busy}>
            {t(busy ? 'auth.submitting' : 'otherDevices.confirm')}
          </Button>
        )}
      </DialogFooter>
    </div>
  );
}
