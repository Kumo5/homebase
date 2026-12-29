import { z } from 'zod';
import { t } from '@/shared/i18n';

/** Prüfregeln für Anmelden und Registrieren (gemeinsam für Formular und später den Supabase-Aufruf). */

export const PASSWORD_MIN_LENGTH = 10;

const email = z
  .string()
  .trim()
  .min(1, t('validation.required'))
  .pipe(z.email(t('validation.email')));

export const loginSchema = z.object({
  email,
  password: z.string().min(1, t('validation.required')),
});

export const emailSchema = z.object({ email });

export const registerSchema = z
  .object({
    email,
    password: z.string().min(PASSWORD_MIN_LENGTH, t('validation.passwordMin', { min: PASSWORD_MIN_LENGTH })),
    passwordRepeat: z.string().min(1, t('validation.required')),
  })
  .refine((v) => v.password === v.passwordRepeat, {
    message: t('validation.passwordMismatch'),
    path: ['passwordRepeat'],
  });

/** Der Server nimmt höchstens 72 Byte (Umlaute zählen doppelt) */
const PASSWORD_MAX_BYTES = 72;

const newPassword = z
  .string()
  .min(PASSWORD_MIN_LENGTH, t('validation.passwordMin', { min: PASSWORD_MIN_LENGTH }))
  .refine((v) => new TextEncoder().encode(v).length <= PASSWORD_MAX_BYTES, t('validation.passwordMax'));

/** Neues Passwort nach „Passwort vergessen?“ */
export const newPasswordSchema = z
  .object({ password: newPassword, passwordRepeat: z.string().min(1, t('validation.required')) })
  .refine((v) => v.password === v.passwordRepeat, { message: t('validation.passwordMismatch'), path: ['passwordRepeat'] });

export const changePasswordSchema = z
  .object({
    current: z.string().min(1, t('validation.required')),
    password: newPassword,
    passwordRepeat: z.string().min(1, t('validation.required')),
  })
  .refine((v) => v.password === v.passwordRepeat, { message: t('validation.passwordMismatch'), path: ['passwordRepeat'] })
  .refine((v) => v.password !== v.current, { message: t('auth.error.samePassword'), path: ['password'] });

/** Code der Authenticator-App; Leerzeichen („123 456“) sind erlaubt */
export const codeSchema = z.object({
  code: z
    .string()
    .transform((v) => v.replace(/\s/g, ''))
    .pipe(z.string().regex(/^\d{6}$/, t('twoFactor.codeFormat'))),
});

/** Code aus der E-Mail. Die Länge stellt man in Supabase ein (6 bis 10 Ziffern) */
export const resetCodeSchema = z.object({
  code: z
    .string()
    .transform((v) => v.replace(/\s/g, ''))
    .pipe(z.string().regex(/^\d{6,10}$/, t('forgot.codeFormat'))),
});

export type LoginInput = z.infer<typeof loginSchema>;
export type RegisterInput = z.infer<typeof registerSchema>;

/** Wandelt zod-Fehler in { feldname: 'erste Meldung' } für die Anzeige unter den Feldern. */
export function fieldErrors(error: z.ZodError): Record<string, string> {
  const result: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? '');
    if (key && !(key in result)) result[key] = issue.message;
  }
  return result;
}
