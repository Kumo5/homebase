import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { useAuth } from '@/shared/auth/AuthProvider';
import { authErrorMessage } from '@/shared/auth/auth';
import { CodeField } from '@/shared/auth/CodeField';
import {
  RESET_WAIT_MS,
  clearPendingReset,
  openReset,
  readPendingReset,
  requestResetCode,
  type PendingReset,
  type ResetStep,
} from '@/shared/auth/passwordReset';
import { PASSWORD_MIN_LENGTH, codeSchema, emailSchema, fieldErrors, newPasswordSchema, resetCodeSchema } from '@/shared/auth/schemas';
import { t } from '@/shared/i18n';
import { Button } from '@/shared/ui/button';
import { FormField } from '@/shared/ui/form-field';
import { AuthLayout, FormError } from './AuthLayout';

/**
 * „Passwort vergessen?“: E-Mail-Adresse → Code aus der E-Mail → (Code der Authenticator-App) → neues Passwort.
 * Angemeldet geht es nur für das eigene Konto; abmelden muss man sich dafür nicht.
 */
export default function ForgotPasswordPage() {
  const { status, user, expired } = useAuth();
  const navigate = useNavigate();
  const typedEmail = (useLocation().state as { email?: string } | null)?.email;
  const own = status === 'signedIn' && !expired ? user : null;
  const [pending, setPending] = useState<PendingReset | null>(() => {
    const stored = readPendingReset();
    return own && stored?.email !== own.email ? null : stored;
  });
  const [step, setStep] = useState<ResetStep | null>(null);
  const [secondOk, setSecondOk] = useState(false);
  const [done, setDone] = useState<{ othersSignedOut: boolean } | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const wait = useWait(pending);

  // Seite verlassen, bevor das neue Passwort gilt: die vorläufige Anmeldung nicht stehen lassen
  const open = useRef<ResetStep | null>(null);
  const left = useRef(false);
  useEffect(() => {
    left.current = false;
    return () => {
      left.current = true;
      open.current?.cancel();
    };
  }, []);

  async function run(action: () => Promise<void>) {
    if (busy) return;
    setErrors({});
    setFormError(null);
    setBusy(true);
    try {
      await action();
    } catch (error) {
      setFormError(authErrorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  const fields = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    return Object.fromEntries(new FormData(event.currentTarget));
  };

  function onEmail(event: FormEvent<HTMLFormElement>) {
    const result = emailSchema.safeParse(fields(event));
    if (!result.success) return setErrors(fieldErrors(result.error));
    void run(async () => setPending(await requestResetCode(result.data.email)));
  }

  function onResetCode(event: FormEvent<HTMLFormElement>) {
    const result = resetCodeSchema.safeParse(fields(event));
    if (!result.success) return setErrors(fieldErrors(result.error));
    void run(async () => {
      const next = await openReset(pending!, result.data.code, own?.id);
      if (left.current) return next.cancel();
      open.current = next;
      setStep(next);
    });
  }

  function onSecondCode(event: FormEvent<HTMLFormElement>) {
    const result = codeSchema.safeParse(fields(event));
    if (!result.success) return setErrors(fieldErrors(result.error));
    void run(async () => {
      await step!.submitCode(result.data.code);
      setSecondOk(true);
    });
  }

  function onPassword(event: FormEvent<HTMLFormElement>) {
    const result = newPasswordSchema.safeParse(fields(event));
    if (!result.success) return setErrors(fieldErrors(result.error));
    void run(async () => {
      // Während des Speicherns nicht abbrechen: Gilt das Passwort schon, soll das Gerät auch angemeldet werden
      open.current = null;
      try {
        setDone(await step!.save(result.data.password));
      } catch (error) {
        if (left.current) step!.cancel();
        else open.current = step;
        throw error;
      }
    });
  }

  function resend() {
    void run(async () => setPending(await requestResetCode(pending!.email)));
  }

  function otherEmail() {
    clearPendingReset();
    setPending(null);
    setErrors({});
    setFormError(null);
  }

  function leave() {
    clearPendingReset();
    void navigate(own ? '/einstellungen' : '/anmelden', { replace: true });
  }

  const back = (
    <Button type="button" variant="link" className="self-center" disabled={busy} onClick={leave}>
      {t(own ? 'common.cancel' : 'twoFactor.login.back')}
    </Button>
  );
  const submit = (label: string) => (
    <>
      <FormError>{formError}</FormError>
      <Button type="submit" size="lg" className="mt-1 w-full" disabled={busy || status === 'unconfigured'}>
        {busy ? t('auth.submitting') : label}
      </Button>
    </>
  );

  if (done) {
    return (
      <AuthLayout title={t('password.done.title')} intro={t(done.othersSignedOut ? 'password.done.text' : 'password.done.partly')}>
        <Button asChild size="lg" className="w-full">
          <Link to="/" replace>
            {t('forgot.toApp')}
          </Link>
        </Button>
      </AuthLayout>
    );
  }

  if (step && (!step.needsCode || secondOk)) {
    return (
      <AuthLayout title={t('password.new')} intro={t('password.hint')}>
        <form key="password" noValidate onSubmit={onPassword} className="flex flex-col gap-5" aria-busy={busy}>
          {/* damit Passwort-Manager das richtige Konto vorschlagen */}
          <input type="text" name="username" autoComplete="username" value={pending?.email ?? ''} readOnly hidden />
          <FormField
            id="password"
            name="password"
            type="password"
            autoComplete="new-password"
            autoFocus
            label={t('password.new')}
            hint={t('auth.passwordHint', { min: PASSWORD_MIN_LENGTH })}
            error={errors.password}
            readOnly={busy}
          />
          <FormField
            id="passwordRepeat"
            name="passwordRepeat"
            type="password"
            autoComplete="new-password"
            label={t('password.repeat')}
            error={errors.passwordRepeat}
            readOnly={busy}
          />
          {submit(t('forgot.save'))}
          {back}
        </form>
      </AuthLayout>
    );
  }

  if (step) {
    return (
      <AuthLayout title={t('twoFactor.login.title')} intro={t('twoFactor.login.text')}>
        <form key="second" noValidate onSubmit={onSecondCode} className="flex flex-col gap-5" aria-busy={busy}>
          <CodeField id="code" autoFocus error={errors.code} readOnly={busy} />
          {submit(t('forgot.next'))}
          {back}
          <p className="text-sm text-muted-foreground">{t('twoFactor.login.lost')}</p>
        </form>
      </AuthLayout>
    );
  }

  if (pending) {
    return (
      <AuthLayout title={t('twoFactor.login.title')} intro={t(pending.used ? 'forgot.code.used' : 'forgot.code.text', { email: pending.email })}>
        <form key="mail" noValidate onSubmit={onResetCode} className="flex flex-col gap-5" aria-busy={busy}>
          {pending.used ? (
            <FormError>{formError}</FormError>
          ) : (
            <>
              <FormField
                id="code"
                name="code"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={14}
                autoFocus
                label={t('forgot.code')}
                error={errors.code}
                readOnly={busy}
              />
              {submit(t('forgot.next'))}
            </>
          )}
          <div className="flex flex-col items-center gap-1">
            <Button type="button" variant={pending.used ? 'default' : 'link'} size={pending.used ? 'lg' : undefined} className={pending.used ? 'w-full' : undefined} disabled={busy || wait > 0} onClick={resend}>
              {wait > 0 ? t('forgot.resend.wait', { seconds: wait }) : t('forgot.resend')}
            </Button>
            {own ? null : (
              <Button type="button" variant="link" disabled={busy} onClick={otherEmail}>
                {t('forgot.otherEmail')}
              </Button>
            )}
            {back}
          </div>
          {pending.used ? null : <p className="text-sm text-muted-foreground">{t('forgot.code.nothing')}</p>}
        </form>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout title={t('forgot.title')} intro={t('forgot.text')}>
      <form key="email" noValidate onSubmit={onEmail} className="flex flex-col gap-5" aria-busy={busy}>
        <FormField
          id="email"
          name="email"
          type="email"
          autoComplete="email"
          inputMode="email"
          defaultValue={own?.email ?? typedEmail ?? user?.email ?? ''}
          readOnly={busy || own !== null}
          label={t('auth.email')}
          error={errors.email}
        />
        {submit(t('forgot.send'))}
        {back}
      </form>
    </AuthLayout>
  );
}

/** Sekunden, bis ein neuer Code angefordert werden kann */
function useWait(pending: PendingReset | null): number {
  const [now, setNow] = useState(() => Date.now());
  const until = pending ? pending.sentAt + RESET_WAIT_MS : 0;
  useEffect(() => {
    if (until <= Date.now()) return;
    const timer = setInterval(() => {
      setNow(Date.now());
      if (Date.now() >= until) clearInterval(timer);
    }, 1000);
    return () => clearInterval(timer);
  }, [until]);
  return Math.min(RESET_WAIT_MS / 1000, Math.max(0, Math.ceil((until - Math.max(now, pending?.sentAt ?? 0)) / 1000)));
}
