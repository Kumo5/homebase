import { describe, expect, it } from 'vitest';
import { t } from '@/shared/i18n';
import { fieldErrors, loginSchema, registerSchema } from './schemas';

function errorsOf(result: { success: boolean; error?: unknown }) {
  if (result.success) return {};
  return fieldErrors(result.error as Parameters<typeof fieldErrors>[0]);
}

describe('Login-Formular', () => {
  it('akzeptiert gültige Eingaben und entfernt Leerzeichen um die E-Mail', () => {
    const r = loginSchema.safeParse({ email: '  ich@example.de ', password: 'x' });
    expect(r.success).toBe(true);
    expect(r.data?.email).toBe('ich@example.de');
  });

  it('meldet leere Felder auf Deutsch', () => {
    const e = errorsOf(loginSchema.safeParse({ email: '', password: '' }));
    expect(e.email).toBe(t('validation.required'));
    expect(e.password).toBe(t('validation.required'));
  });

  it('meldet ungültige E-Mail', () => {
    expect(errorsOf(loginSchema.safeParse({ email: 'keine-mail', password: 'x' })).email).toBe(t('validation.email'));
  });
});

describe('Registrieren-Formular', () => {
  it('verlangt mindestens 10 Zeichen', () => {
    const e = errorsOf(registerSchema.safeParse({ email: 'a@b.de', password: 'kurz', passwordRepeat: 'kurz' }));
    expect(e.password).toBe('Das Passwort muss mindestens 10 Zeichen lang sein.');
  });

  it('verlangt gleiche Passwörter', () => {
    const e = errorsOf(
      registerSchema.safeParse({ email: 'a@b.de', password: 'langes-passwort', passwordRepeat: 'anderes-passwort' }),
    );
    expect(e.passwordRepeat).toBe(t('validation.passwordMismatch'));
  });

  it('akzeptiert gültige Eingaben', () => {
    const r = registerSchema.safeParse({ email: 'a@b.de', password: 'langes-passwort', passwordRepeat: 'langes-passwort' });
    expect(r.success).toBe(true);
  });
});
