import { useId, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { authErrorMessage } from '@/shared/auth/auth';
import { changePassword } from '@/shared/auth/password';
import { PASSWORD_MIN_LENGTH, changePasswordSchema, fieldErrors } from '@/shared/auth/schemas';
import { t } from '@/shared/i18n';
import { useLeaveUnsaved, useUnsaved } from '@/shared/lib/unsaved';
import { useData } from '@/shared/sync/DataProvider';
import { Button } from '@/shared/ui/button';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/shared/ui/dialog';
import { FormField } from '@/shared/ui/form-field';

/** „Passwort ändern“: bisheriges und zweimal das neue. Das Ergebnis steht im Dialog, nicht nur in einer kurzen Meldung. */
export function PasswordDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const [busy, setBusy] = useState(false);
  return (
    <Dialog open={open} locked={busy} onOpenChange={onOpenChange}>
      <DialogContent showCloseButton={false} className="max-h-[calc(100dvh-2rem)] overflow-y-auto">
        {open ? <PasswordForm busy={busy} setBusy={setBusy} /> : null}
      </DialogContent>
    </Dialog>
  );
}

function PasswordForm({ busy, setBusy }: { busy: boolean; setBusy: (busy: boolean) => void }) {
  const id = useId();
  const { email } = useData();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [done, setDone] = useState<{ othersSignedOut: boolean } | null>(null);
  const [typed, setTyped] = useState(false);
  useUnsaved(done ? null : typed);
  const leave = useLeaveUnsaved();
  const navigate = useNavigate();

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setFormError(null);
    const result = changePasswordSchema.safeParse(Object.fromEntries(new FormData(event.currentTarget)));
    if (!result.success) return setErrors(fieldErrors(result.error));
    setErrors({});
    setBusy(true);
    try {
      setDone(await changePassword(email ?? '', result.data.current, result.data.password));
    } catch (error) {
      if ((error as { code?: unknown } | null)?.code === 'invalid_credentials') setErrors({ current: t('password.wrong') });
      else setFormError(authErrorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <div className="flex min-w-0 flex-col gap-5">
        <DialogHeader>
          <DialogTitle>{t('password.done.title')}</DialogTitle>
          <DialogDescription>{t(done.othersSignedOut ? 'password.done.text' : 'password.done.partly')}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <DialogClose asChild>
            <Button autoFocus>{t('common.close')}</Button>
          </DialogClose>
        </DialogFooter>
      </div>
    );
  }

  return (
    <form
      noValidate
      onSubmit={(e) => void onSubmit(e)}
      onChange={(e) => setTyped(['current', 'password', 'passwordRepeat'].some((field) => new FormData(e.currentTarget).get(field)))}
      className="flex min-w-0 flex-col gap-5"
      aria-busy={busy}
    >
      <DialogHeader>
        <DialogTitle>{t('password.open')}</DialogTitle>
        <DialogDescription>{t('password.hint')}</DialogDescription>
      </DialogHeader>
      {/* damit Passwort-Manager das richtige Konto vorschlagen */}
      <input type="text" name="username" autoComplete="username" value={email ?? ''} readOnly hidden />
      <FormField id={`${id}-current`} name="current" type="password" autoComplete="current-password" label={t('password.current')} error={errors.current} readOnly={busy} />
      <Button type="button" variant="link" className="-mt-3 self-start px-0" disabled={busy} onClick={() => leave(() => void navigate('/passwort-vergessen'))}>
        {t('forgot.link')}
      </Button>
      <FormField
        id={`${id}-new`}
        name="password"
        type="password"
        autoComplete="new-password"
        label={t('password.new')}
        hint={t('auth.passwordHint', { min: PASSWORD_MIN_LENGTH })}
        error={errors.password}
        readOnly={busy}
      />
      <FormField id={`${id}-repeat`} name="passwordRepeat" type="password" autoComplete="new-password" label={t('password.repeat')} error={errors.passwordRepeat} readOnly={busy} />
      {formError ? (
        <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2.5 text-[15px] text-destructive">
          {formError}
        </p>
      ) : null}
      <DialogFooter>
        <DialogClose asChild>
          <Button type="button" variant="outline" disabled={busy}>
            {t('common.cancel')}
          </Button>
        </DialogClose>
        <Button type="submit" disabled={busy}>
          {t(busy ? 'auth.submitting' : 'password.submit')}
        </Button>
      </DialogFooter>
    </form>
  );
}
