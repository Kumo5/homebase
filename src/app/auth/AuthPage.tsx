import { useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate } from 'react-router';
import { MailCheck } from 'lucide-react';
import { t } from '@/shared/i18n';
import { authErrorMessage, signUp } from '@/shared/auth/auth';
import { CodeField } from '@/shared/auth/CodeField';
import { readPendingReset } from '@/shared/auth/passwordReset';
import { startSignIn, type CodeStep } from '@/shared/auth/secondFactor';
import { readPendingInvite } from '@/shared/household/invitations';
import { useAuth } from '@/shared/auth/AuthProvider';
import { PASSWORD_MIN_LENGTH, codeSchema, fieldErrors, loginSchema, registerSchema } from '@/shared/auth/schemas';
import { Button } from '@/shared/ui/button';
import { FormField } from '@/shared/ui/form-field';
import { AuthLayout, FormError } from './AuthLayout';
import { LoginNoticeBox } from './LoginNoticeBox';

/** Anmelden und Registrieren (E-Mail + Passwort). Wer angemeldet ist, landet direkt auf der Startseite. */
export default function AuthPage({ mode }: { mode: 'login' | 'register' }) {
  const isLogin = mode === 'login';
  const { status, user, expired } = useAuth();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** Passwort stimmt, es fehlt noch der Code der Authenticator-App */
  const [codeStep, setCodeStep] = useState<CodeStep | null>(null);
  const navigate = useNavigate();
  const [registeredEmail, setRegisteredEmail] = useState<string | null>(null);

  if (status === 'signedIn' && !expired) return <Navigate to="/" replace />;
  // iOS hat die App beim Wechsel ins Postfach beendet: zurück zur Eingabe des Codes
  if (isLogin && !busy && !codeStep && readPendingReset()) return <Navigate to="/passwort-vergessen" replace />;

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
        setCodeStep(await startSignIn(result.data.email, result.data.password));
        // Ohne zweiten Faktor: Weiter geht es automatisch: Die Anmeldung meldet sich, die Seite wechselt zum Start.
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

  async function onCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !codeStep) return;
    setFormError(null);
    const result = codeSchema.safeParse(Object.fromEntries(new FormData(event.currentTarget)));
    if (!result.success) return setErrors(fieldErrors(result.error));
    setErrors({});
    setBusy(true);
    try {
      await codeStep.submit(result.data.code);
    } catch (error) {
      setFormError(authErrorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  function backToPassword() {
    codeStep?.cancel();
    setCodeStep(null);
    setErrors({});
    setFormError(null);
  }

  return (
    <AuthLayout
      title={registeredEmail ? t('auth.register.done.title') : t(codeStep ? 'twoFactor.login.title' : isLogin ? 'auth.login.title' : 'auth.register.title')}
      intro={
        registeredEmail
          ? null
          : codeStep
            ? t('twoFactor.login.text')
            : isLogin && readPendingInvite()
              ? t('inviteEntry.haveAccountHint')
              : t(isLogin ? 'auth.login.intro' : 'auth.register.intro')
      }
    >
      {isLogin && !codeStep ? <LoginNoticeBox expiredUserId={expired ? user?.id : undefined} /> : null}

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
      ) : codeStep ? (
        <form key="code" noValidate onSubmit={(e) => void onCode(e)} className="flex flex-col gap-5" aria-busy={busy}>
          <CodeField id="code" autoFocus error={errors.code} readOnly={busy} />
          <FormError>{formError}</FormError>
          <Button type="submit" size="lg" className="mt-1 w-full" disabled={busy}>
            {t(busy ? 'auth.submitting' : 'auth.login.submit')}
          </Button>
          <Button type="button" variant="link" className="self-center" disabled={busy} onClick={backToPassword}>
            {t('twoFactor.login.back')}
          </Button>
          <p className="text-sm text-muted-foreground">{t('twoFactor.login.lost')}</p>
        </form>
      ) : (
        <>
          <form key="password" noValidate onSubmit={onSubmit} className="flex flex-col gap-5" aria-busy={busy}>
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
            <FormError>{formError}</FormError>
            <Button type="submit" size="lg" className="mt-1 w-full" disabled={busy || status === 'unconfigured'}>
              {busy ? t('auth.submitting') : t(isLogin ? 'auth.login.submit' : 'auth.register.submit')}
            </Button>
          </form>

          <div className="flex flex-col items-center gap-1">
            {isLogin ? (
              <Button
                type="button"
                variant="link"
                onClick={() => void navigate('/passwort-vergessen', { state: { email: (document.getElementById('email') as HTMLInputElement | null)?.value } })}
              >
                {t('forgot.link')}
              </Button>
            ) : null}
            <Button asChild variant="link">
              <Link to={isLogin ? '/registrieren' : '/anmelden'}>
                {t(isLogin ? 'auth.login.toRegister' : 'auth.register.toLogin')}
              </Link>
            </Button>
          </div>
        </>
      )}
    </AuthLayout>
  );
}
