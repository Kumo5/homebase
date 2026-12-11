import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { ArrowLeft } from 'lucide-react';
import { toast } from 'sonner';
import { t } from '@/shared/i18n';
import { PASSWORD_MIN_LENGTH, fieldErrors, loginSchema, registerSchema } from '@/shared/auth/schemas';
import { Button } from '@/shared/ui/button';
import { FormField } from '@/shared/ui/form-field';
import { Logo } from '@/app/layout/Logo';

/**
 * Anmelden und Registrieren. In Phase 1a nur die Oberfläche mit Eingabeprüfung;
 * die Verbindung zu Supabase folgt in Phase 1b.
 */
export default function AuthPage({ mode }: { mode: 'login' | 'register' }) {
  const isLogin = mode === 'login';
  const [errors, setErrors] = useState<Record<string, string>>({});

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.currentTarget));
    const result = (isLogin ? loginSchema : registerSchema).safeParse(data);
    if (!result.success) {
      setErrors(fieldErrors(result.error));
      return;
    }
    setErrors({});
    toast(t('auth.notConnected'));
  }

  return (
    <div className="flex min-h-dvh flex-col bg-background px-4 pt-[calc(env(safe-area-inset-top)+16px)] pb-10">
      <div className="mx-auto w-full max-w-sm">
        <Button asChild variant="ghost" className="-ml-3 text-muted-foreground">
          <Link to="/einstellungen">
            <ArrowLeft data-icon="inline-start" aria-hidden />
            {t('auth.back')}
          </Link>
        </Button>
      </div>

      <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center gap-8 py-8">
        <div className="flex flex-col gap-4">
          <Logo className="size-14" />
          <div>
            <h1 className="text-[26px] leading-tight font-bold tracking-[-0.015em]">
              {t(isLogin ? 'auth.login.title' : 'auth.register.title')}
            </h1>
            <p className="pt-1 text-muted-foreground">{t(isLogin ? 'auth.login.intro' : 'auth.register.intro')}</p>
          </div>
        </div>

        <form noValidate onSubmit={onSubmit} className="flex flex-col gap-5">
          <FormField
            id="email"
            name="email"
            type="email"
            autoComplete="email"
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
          <Button type="submit" size="lg" className="mt-1 w-full">
            {t(isLogin ? 'auth.login.submit' : 'auth.register.submit')}
          </Button>
        </form>

        <Button asChild variant="link" className="self-center">
          <Link to={isLogin ? '/registrieren' : '/anmelden'}>
            {t(isLogin ? 'auth.login.toRegister' : 'auth.register.toLogin')}
          </Link>
        </Button>
      </main>
    </div>
  );
}
