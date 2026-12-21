import { useState, type FormEvent } from 'react';
import { Link, Navigate } from 'react-router';
import { MailCheck } from 'lucide-react';
import { t } from '@/shared/i18n';
import { authErrorMessage, signIn, signUp } from '@/shared/auth/auth';
import { readPendingInvite } from '@/shared/household/invitations';
import { useAuth } from '@/shared/auth/AuthProvider';
import { PASSWORD_MIN_LENGTH, fieldErrors, loginSchema, registerSchema } from '@/shared/auth/schemas';
import { Button } from '@/shared/ui/button';
import { FormField } from '@/shared/ui/form-field';
import { Logo } from '@/app/layout/Logo';
import { LoginNoticeBox } from './LoginNoticeBox';

/** Anmelden und Registrieren (E-Mail + Passwort). Wer angemeldet ist, landet direkt auf der Startseite. */
export default function AuthPage({ mode }: { mode: 'login' | 'register' }) {
  const isLogin = mode === 'login';
  const { status, user, expired } = useAuth();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [registeredEmail, setRegisteredEmail] = useState<string | null>(null);

  if (status === 'signedIn' && !expired) return <Navigate to="/" replace />;

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.currentTarget));
    setFormError(null);

    if (isLogin) {
      const result = loginSchema.safeParse(data);
      if (!result.success) return setErrors(fieldErrors(result.error));
      setErrors({});
      setBusy(true);
      try {
        await signIn(result.data.email, result.data.password);
        // Weiter geht es automatisch: Die Anmeldung meldet sich, die Seite wechselt zum Start.
      } catch (error) {
        setFormError(authErrorMessage(error));
      } finally {
        setBusy(false);
      }
      return;
    }

    const result = registerSchema.safeParse(data);
    if (!result.success) return setErrors(fieldErrors(result.error));
    setErrors({});
    setBusy(true);
    try {
      await signUp(result.data.email, result.data.password);
      setRegisteredEmail(result.data.email);
    } catch (error) {
      setFormError(authErrorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-dvh flex-col bg-background px-4 pt-[calc(env(safe-area-inset-top)+16px)] pb-10">
      <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center gap-8 py-8">
        <div className="flex flex-col gap-4">
          <Logo className="size-14" />
          <div>
            <h1 className="text-[26px] leading-tight font-bold tracking-[-0.015em]">
              {registeredEmail
                ? t('auth.register.done.title')
                : t(isLogin ? 'auth.login.title' : 'auth.register.title')}
            </h1>
            {registeredEmail ? null : (
              <p className="pt-1 text-muted-foreground">
                {isLogin && readPendingInvite()
                  ? t('inviteEntry.haveAccountHint')
                  : t(isLogin ? 'auth.login.intro' : 'auth.register.intro')}
              </p>
            )}
          </div>
        </div>

        {isLogin ? <LoginNoticeBox expiredUserId={expired ? user?.id : undefined} /> : null}

        {status === 'unconfigured' ? (
          <p role="alert" className="rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3">
            {t('auth.notConfigured')}
          </p>
        ) : null}

        {registeredEmail ? (
          <div className="flex flex-col gap-6">
            <div role="status" className="flex gap-3 rounded-xl border border-border bg-card px-4 py-4">
              <MailCheck className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden />
              <p>{t('auth.register.done.text', { email: registeredEmail })}</p>
            </div>
            <Button asChild size="lg" className="w-full">
              <Link to="/anmelden">{t('auth.register.done.toLogin')}</Link>
            </Button>
          </div>
        ) : (
          <>
            <form noValidate onSubmit={onSubmit} className="flex flex-col gap-5" aria-busy={busy}>
              <FormField
                id="email"
                name="email"
                type="email"
                autoComplete="email"
                defaultValue={isLogin && expired ? (user?.email ?? undefined) : undefined}
                inputMode="email"
                label={t('auth.email')}
                error={errors.email}
              />
              <FormField
                id="password"
                name="password"
                type="password"
                autoComplete={isLogin ? 'current-password' : 'new-password'}
                label={t('auth.password')}
                hint={isLogin ? undefined : t('auth.passwordHint', { min: PASSWORD_MIN_LENGTH })}
                error={errors.password}
              />
              {isLogin ? null : (
                <FormField
                  id="passwordRepeat"
                  name="passwordRepeat"
                  type="password"
                  autoComplete="new-password"
                  label={t('auth.passwordRepeat')}
                  error={errors.passwordRepeat}
                />
              )}
              {formError ? (
                <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2.5 text-[15px] text-destructive">
                  {formError}
                </p>
              ) : null}
              <Button type="submit" size="lg" className="mt-1 w-full" disabled={busy || status === 'unconfigured'}>
                {busy ? t('auth.submitting') : t(isLogin ? 'auth.login.submit' : 'auth.register.submit')}
              </Button>
            </form>

            <Button asChild variant="link" className="self-center">
              <Link to={isLogin ? '/registrieren' : '/anmelden'}>
                {t(isLogin ? 'auth.login.toRegister' : 'auth.register.toLogin')}
              </Link>
            </Button>
          </>
        )}
      </main>
    </div>
  );
}
