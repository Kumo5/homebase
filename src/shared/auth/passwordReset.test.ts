import { beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '@/shared/i18n';
import { authErrorMessage } from './auth';
import { clearPendingReset, openReset, readPendingReset, requestResetCode, RESET_CODE_MS } from './passwordReset';
import { newPasswordSchema, resetCodeSchema } from './schemas';

const main = { setSession: vi.fn(), getSession: vi.fn() };
const onDevice = (id?: string) => ({ data: { session: id ? { user: { id } } : null }, error: null });
const temporary = {
  resetPasswordForEmail: vi.fn(),
  verifyOtp: vi.fn(),
  updateUser: vi.fn(),
  signOut: vi.fn(),
  getSession: vi.fn(),
  mfa: { challengeAndVerify: vi.fn() },
};
vi.mock('@/shared/supabase/client', () => ({
  AUTH_STORAGE_KEY: 'homebase.auth',
  getSupabase: () => ({ auth: main }),
  createTemporaryClient: () => ({ auth: temporary }),
}));

const email = 'kim@example.com';
const pending = { email, sentAt: Date.now() };
const noNetwork = { name: 'AuthRetryableFetchError', status: 0 };
const store = new Map<string, string>();
const opened = (factors?: object[]) => temporary.verifyOtp.mockResolvedValue({ data: { user: { id: 'u1', factors } }, error: null });

beforeEach(() => {
  vi.resetAllMocks();
  store.clear();
  vi.stubGlobal('navigator', { onLine: true });
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
    removeItem: (key: string) => void store.delete(key),
  });
  temporary.resetPasswordForEmail.mockResolvedValue({ error: null });
  temporary.updateUser.mockResolvedValue({ error: null });
  temporary.signOut.mockResolvedValue({ error: null });
  temporary.getSession.mockResolvedValue({ data: { session: { access_token: 'a', refresh_token: 'r' } }, error: null });
  main.setSession.mockResolvedValue({ error: null });
  main.getSession.mockResolvedValue(onDevice());
  opened();
});

describe('Code anfordern', () => {
  it('verrät nie, ob es das Konto gibt', async () => {
    for (const error of [null, { code: 'over_email_send_rate_limit', status: 429 }, { code: 'unexpected_failure', status: 500 }, { code: 'email_address_invalid', status: 400 }, { name: 'AuthRetryableFetchError', status: 504 }]) {
      temporary.resetPasswordForEmail.mockResolvedValue({ error });
      await expect(requestResetCode(email)).resolves.toMatchObject({ email });
    }
  });

  it('meldet nur, was mit dem Konto nichts zu tun hat', async () => {
    temporary.resetPasswordForEmail.mockResolvedValue({ error: noNetwork });
    await expect(requestResetCode(email)).rejects.toMatchObject({ code: 'offline' });
    temporary.resetPasswordForEmail.mockResolvedValue({ error: { code: 'over_request_rate_limit', status: 429 } });
    await expect(requestResetCode(email)).rejects.toMatchObject({ code: 'over_request_rate_limit' });
    vi.stubGlobal('navigator', { onLine: false });
    await expect(requestResetCode(email)).rejects.toMatchObject({ code: 'offline' });
    expect(readPendingReset()).toBeNull();
  });

  it('merkt sich 15 Minuten lang Adresse und Zeit, sonst nichts', async () => {
    const { sentAt } = await requestResetCode(email);
    expect(JSON.parse(store.get('homebase.passwordReset')!)).toEqual({ email, sentAt });
    expect(readPendingReset(sentAt + RESET_CODE_MS - 1)).toEqual({ email, sentAt });
    expect(readPendingReset(sentAt + RESET_CODE_MS)).toBeNull();
    expect(store.size).toBe(0);
    await requestResetCode(email);
    clearPendingReset();
    expect(readPendingReset()).toBeNull();
    store.set('homebase.passwordReset', 'kaputt');
    expect(readPendingReset()).toBeNull();
  });
});

describe('Code eingeben und Passwort setzen', () => {
  it('meldet das Gerät erst an, wenn das neue Passwort gilt, und andere Geräte ab', async () => {
    const step = await openReset(pending, '12345678');
    expect(temporary.verifyOtp).toHaveBeenCalledWith({ email, token: '12345678', type: 'recovery' });
    expect(step.needsCode).toBe(false);
    expect(readPendingReset()).toMatchObject({ used: true });
    expect(main.setSession).not.toHaveBeenCalled();
    await expect(step.save('neues-passwort')).resolves.toEqual({ othersSignedOut: true });
    expect(temporary.updateUser).toHaveBeenCalledWith({ password: 'neues-passwort' });
    expect(temporary.signOut).toHaveBeenCalledWith({ scope: 'others' });
    expect(main.setSession).toHaveBeenCalledWith({ access_token: 'a', refresh_token: 'r' });
    expect(readPendingReset()).toBeNull();
  });

  it('falscher oder abgelaufener Code: verständlicher Text, nichts verbraucht', async () => {
    temporary.verifyOtp.mockResolvedValue({ data: { user: null }, error: { code: 'otp_expired', status: 403 } });
    const error = await openReset(pending, '1').catch((e: unknown) => e);
    expect(authErrorMessage(error)).toBe(t('auth.error.resetCode'));
    expect(readPendingReset()).toBeNull();
  });

  it('mit Zwei-Faktor fehlt noch der zweite Code', async () => {
    opened([{ id: 'f1', status: 'verified', factor_type: 'totp' }]);
    const step = await openReset(pending, '12345678');
    expect(step.needsCode).toBe(true);
    temporary.mfa.challengeAndVerify.mockResolvedValueOnce({ error: { code: 'mfa_verification_failed' } }).mockResolvedValue({ error: null });
    await expect(step.submitCode('000000')).rejects.toMatchObject({ code: 'mfa_verification_failed' });
    await step.submitCode('123456');
    expect(temporary.mfa.challengeAndVerify).toHaveBeenLastCalledWith({ factorId: 'f1', code: '123456' });
  });

  it('angemeldet: nur für das eigene Konto', async () => {
    await expect(openReset(pending, '12345678', 'u2')).rejects.toMatchObject({ code: 'session_not_found' });
    expect(temporary.signOut).toHaveBeenCalledWith({ scope: 'local' });
    expect(temporary.updateUser).not.toHaveBeenCalled();
    await expect(openReset(pending, '12345678', 'u1')).resolves.toBeTruthy();
  });

  it('meldet sich inzwischen in einem anderen Tab jemand anderes an, bleibt dessen Anmeldung', async () => {
    const step = await openReset(pending, '12345678');
    main.getSession.mockResolvedValue(onDevice('u2'));
    await expect(step.save('neues-passwort')).rejects.toMatchObject({ code: 'reset_other_user' });
    expect(temporary.updateUser).not.toHaveBeenCalled();
    // erst während des Speicherns: Das Passwort gilt dann, angemeldet wird trotzdem nicht
    main.getSession.mockResolvedValueOnce(onDevice());
    await expect(step.save('neues-passwort')).rejects.toMatchObject({ code: 'reset_sign_in' });
    expect(main.setSession).not.toHaveBeenCalled();
  });

  it('Abbrechen beendet die vorläufige Anmeldung und ändert sonst nichts', async () => {
    (await openReset(pending, '12345678')).cancel();
    expect(temporary.signOut).toHaveBeenCalledWith({ scope: 'local' });
    expect(temporary.updateUser).not.toHaveBeenCalled();
    expect(main.setSession).not.toHaveBeenCalled();
  });

  it('keine Antwort beim Speichern: beim zweiten Mal zählt „gleiches Passwort“ als geklappt, ein anderes nicht', async () => {
    const step = await openReset(pending, '12345678');
    temporary.updateUser.mockResolvedValueOnce({ error: noNetwork }).mockResolvedValue({ error: { code: 'same_password' } });
    await expect(step.save('neues-passwort')).rejects.toMatchObject({ code: 'reset_unknown' });
    await expect(step.save('anderes-passwort')).rejects.toMatchObject({ code: 'same_password' });
    await expect(step.save('neues-passwort')).resolves.toBeTruthy();
  });

  it('klappt nur das Anmelden nicht, sagt die App, dass das neue Passwort gilt, und versucht nur das noch einmal', async () => {
    const step = await openReset(pending, '12345678');
    main.setSession.mockResolvedValueOnce({ error: noNetwork });
    const error = await step.save('neues-passwort').catch((e: unknown) => e);
    expect(authErrorMessage(error)).toBe(t('auth.error.resetSignIn'));
    await step.save('neues-passwort');
    expect(temporary.updateUser).toHaveBeenCalledTimes(1);
  });

  it('sagt ehrlich, wenn das Abmelden der anderen Geräte nicht sicher ist', async () => {
    const step = await openReset(pending, '12345678');
    temporary.signOut.mockResolvedValue({ error: { status: 500 } });
    await expect(step.save('neues-passwort')).resolves.toEqual({ othersSignedOut: false });
  });
});

it('Formulare: Leerzeichen im Code sind egal, Passwörter müssen passen', () => {
  expect(resetCodeSchema.parse({ code: ' 1234 5678 ' }).code).toBe('12345678');
  expect(resetCodeSchema.safeParse({ code: '12345' }).success).toBe(false);
  expect(newPasswordSchema.safeParse({ password: 'lang-genug-1', passwordRepeat: 'lang-genug-1' }).success).toBe(true);
  expect(newPasswordSchema.safeParse({ password: 'lang-genug-1', passwordRepeat: 'lang-genug-2' }).success).toBe(false);
  expect(newPasswordSchema.safeParse({ password: 'ä'.repeat(40), passwordRepeat: 'ä'.repeat(40) }).success).toBe(false);
});
