import { useEffect, useId, useState, type FormEvent } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router';
import { authErrorMessage, signUpWithInvitation } from '@/shared/auth/auth';
import { startSignIn } from '@/shared/auth/secondFactor';
import { useAuth } from '@/shared/auth/AuthProvider';
import { PASSWORD_MIN_LENGTH } from '@/shared/auth/schemas';
import {
  InviteError,
  MEMBER_NAME_MAX,
  formatInviteCode,
  inviteErrorMessage,
  isInviteCodeShape,
  normalizeInviteCode,
  rememberPendingInvite,
  rememberPendingSignupName,
} from '@/shared/household/invitations';
import { t } from '@/shared/i18n';
import { Button } from '@/shared/ui/button';
import { FormField } from '@/shared/ui/form-field';
import { LoadingScreen } from '@/shared/ui/loading-screen';
import { Logo } from '@/app/layout/Logo';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Einladungs-Link …/#/einladung?code=… (Phase 7b), auch ohne Anmeldung erreichbar.
 * Angemeldet: weiter zu „Haushalt beitreten“. Sonst: anmelden (danach geht es mit dem gemerkten Code weiter)
 * oder ein neues Konto über die Serverfunktion homebase-join anlegen (offene Registrierung bleibt gesperrt).
 */
export default function InviteEntryPage() {
  const { status, expired } = useAuth();
  const [params] = useSearchParams();
  const raw = params.get('code') ?? '';
  const valid = isInviteCodeShape(raw);
  const [mode, setMode] = useState<'choose' | 'signup'>('choose');

  // Code für nach dem Anmelden merken (nur in diesem Tab)
  useEffect(() => {
    if (valid) rememberPendingInvite(raw);
  }, [raw, valid]);

  if (status === 'loading') return <LoadingScreen label={t('auth.loading')} />;
  if (status === 'signedIn' && !expired) {
    return <Navigate to={valid ? `/haushalt-beitreten?code=${formatInviteCode(raw)}` : '/haushalt-beitreten'} replace />;
  }

  return (
    <div className="flex min-h-dvh flex-col bg-background px-4 pt-[calc(env(safe-area-inset-top)+16px)] pb-10">
      <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center gap-8 py-8">
        <Logo className="size-14" />
        {!valid ? (
          <div className="flex flex-col gap-4">
            <h1 className="text-[26px] leading-tight font-bold tracking-[-0.015em]">{t('inviteEntry.title')}</h1>
            <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2.5 text-[15px] text-destructive">
              {t('inviteEntry.noCode')}
            </p>
            <Button asChild variant="outline" className="self-start">
              <Link to="/anmelden">{t('auth.login.submit')}</Link>
            </Button>
          </div>
        ) : mode === 'choose' ? (
          <div className="flex flex-col gap-6">
            <div className="flex flex-col gap-3">
              <h1 className="text-[26px] leading-tight font-bold tracking-[-0.015em]">{t('inviteEntry.title')}</h1>
              <p className="text-muted-foreground">{t('inviteEntry.intro')}</p>
            </div>
            <div className="flex flex-col gap-3">
              <Button size="lg" className="w-full" onClick={() => setMode('signup')}>
                {t('inviteEntry.newAccount')}
              </Button>
              <Button asChild size="lg" variant="outline" className="w-full">
                <Link to="/anmelden">{t('inviteEntry.haveAccount')}</Link>
              </Button>
              <p className="text-sm text-muted-foreground">{t('inviteEntry.haveAccountHint')}</p>
            </div>
          </div>
        ) : (
          <SignupForm code={normalizeInviteCode(raw)} onBack={() => setMode('choose')} />
        )}
      </main>
    </div>
  );
}

type Fields = { name: string; email: string; emailRepeat: string; password: string };

function SignupForm({ code, onBack }: { code: string; onBack: () => void }) {
  const id = useId();
  const [errors, setErrors] = useState<Partial<Record<keyof Fields | 'form', string>>>({});
  const [emailTaken, setEmailTaken] = useState(false);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.currentTarget)) as Record<string, string>;
    const fields: Fields = {
      name: (data.name ?? '').trim(),
      email: (data.email ?? '').trim().toLowerCase(),
      emailRepeat: (data.emailRepeat ?? '').trim().toLowerCase(),
      password: data.password ?? '',
    };
    const next: typeof errors = {};
    if (!fields.name || fields.name.length > MEMBER_NAME_MAX) next.name = t('invite.error.invalid_name');
    if (!EMAIL_RE.test(fields.email)) next.email = t('invite.error.invalid_email');
    else if (fields.email !== fields.emailRepeat) next.emailRepeat = t('invite.error.email_mismatch');
    if (fields.password.length < PASSWORD_MIN_LENGTH) next.password = t('invite.error.weak_password');
    else if (new TextEncoder().encode(fields.password).length > 72) next.password = t('invite.error.password_too_long');
    if (Object.keys(next).length) return setErrors(next);

    setErrors({});
    setBusy(true);
    try {
      await signUpWithInvitation({
        code,
        email: fields.email,
        emailRepeat: fields.emailRepeat,
        password: fields.password,
        displayName: fields.name,
      });
    } catch (error) {
      const key = (error as { code?: unknown }).code;
      setEmailTaken(key === 'email_taken');
      setErrors({ form: inviteErrorMessage(new InviteError(typeof key === 'string' ? key : 'server_error')) });
      setBusy(false);
      return;
    }
    // Konto steht und ist Mitglied: anmelden, danach führt die App von selbst in den Haushalt
    rememberPendingSignupName(fields.name);
    try {
      // ein eben angelegtes Konto hat noch keinen zweiten Faktor
      await startSignIn(fields.email, fields.password);
    } catch (error) {
      setErrors({ form: authErrorMessage(error) });
      setBusy(false);
    }
  }

  return (
    <form noValidate onSubmit={(e) => void submit(e)} className="flex flex-col gap-5" aria-busy={busy}>
      <div>
        <h1 className="text-[26px] leading-tight font-bold tracking-[-0.015em]">{t('inviteEntry.signup.title')}</h1>
        <p className="pt-1 text-muted-foreground">{t('inviteEntry.signup.intro')}</p>
      </div>
      <FormField
        id={`${id}-name`}
        name="name"
        label={t('join.name')}
        hint={t('join.nameHint')}
        maxLength={MEMBER_NAME_MAX}
        autoComplete="nickname"
        error={errors.name}
      />
      <FormField
        id={`${id}-email`}
        name="email"
        type="email"
        inputMode="email"
        autoComplete="email"
        label={t('auth.email')}
        error={errors.email}
      />
      <FormField
        id={`${id}-email-repeat`}
        name="emailRepeat"
        type="email"
        inputMode="email"
        autoComplete="off"
        label={t('inviteEntry.signup.emailRepeat')}
        error={errors.emailRepeat}
      />
      <FormField
        id={`${id}-password`}
        name="password"
        type="password"
        autoComplete="new-password"
        label={t('auth.password')}
        hint={t('auth.passwordHint', { min: PASSWORD_MIN_LENGTH })}
        error={errors.password}
      />
      {errors.form ? (
        <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2.5 text-[15px] text-destructive">
          {errors.form}
        </p>
      ) : null}
      {emailTaken ? (
        <Button asChild variant="outline" className="w-full">
          <Link to="/anmelden">{t('inviteEntry.toLogin')}</Link>
        </Button>
      ) : null}
      <Button type="submit" size="lg" className="mt-1 w-full" disabled={busy}>
        {busy ? t('auth.submitting') : t('inviteEntry.signup.submit')}
      </Button>
      <Button type="button" variant="link" className="self-center" onClick={onBack} disabled={busy}>
        {t('inviteEntry.signup.back')}
      </Button>
    </form>
  );
}
