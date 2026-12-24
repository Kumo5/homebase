import { beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '@/shared/i18n';
import { authErrorMessage } from './auth';
import { changePassword, signOutOtherDevices } from './password';
import { changePasswordSchema, fieldErrors } from './schemas';

const calls: string[] = [];
const main = {
  getSession: vi.fn(),
  getUser: vi.fn(),
  updateUser: vi.fn(),
  signOut: vi.fn(),
  signInWithPassword: vi.fn(),
};
const temporary = { signInWithPassword: vi.fn(), signOut: vi.fn() };
vi.mock('@/shared/supabase/client', () => ({
  AUTH_STORAGE_KEY: 'homebase.auth',
  getSupabase: () => ({ auth: main }),
  createTemporaryClient: () => ({ auth: temporary }),
}));

beforeEach(() => {
  vi.stubGlobal('navigator', { onLine: true });
  calls.length = 0;
  for (const mock of [...Object.values(main), ...Object.values(temporary)]) mock.mockReset();
  main.getSession.mockResolvedValue({ data: { session: { user: { id: 'u1' } } }, error: null });
  main.getUser.mockResolvedValue({ data: { user: { id: 'u1' } }, error: null });
  main.updateUser.mockImplementation(async () => (calls.push('neu'), { error: null }));
  main.signOut.mockImplementation(async ({ scope }) => (calls.push(`ab:${scope}`), { error: null }));
  temporary.signInWithPassword.mockImplementation(async () => (calls.push('pruefen'), { data: { user: { id: 'u1' } }, error: null }));
  temporary.signOut.mockResolvedValue({ error: null });
});

describe('Passwort ändern', () => {
  it('prüft das alte getrennt, setzt das neue und meldet nur die anderen Geräte ab', async () => {
    expect(await changePassword('kim@example.com', 'altes-passwort', 'neues-passwort')).toEqual({ othersSignedOut: true });
    expect(calls).toEqual(['pruefen', 'neu', 'ab:others']);
    expect(main.signInWithPassword).not.toHaveBeenCalled();
    expect(temporary.signOut).toHaveBeenCalledWith({ scope: 'local' });
  });

  it('falsches altes Passwort: nichts wird geändert', async () => {
    temporary.signInWithPassword.mockResolvedValue({ data: { user: null }, error: { code: 'invalid_credentials', status: 400 } });
    await expect(changePassword('kim@example.com', 'x', 'neues-passwort')).rejects.toMatchObject({ code: 'invalid_credentials' });
    expect(calls).toEqual([]);
  });

  it('inzwischen ist ein anderes Konto angemeldet: nichts wird geändert', async () => {
    main.getSession.mockResolvedValue({ data: { session: { user: { id: 'u2' } } }, error: null });
    await expect(changePassword('kim@example.com', 'altes-passwort', 'neues-passwort')).rejects.toMatchObject({ code: 'session_not_found' });
    expect(calls).toEqual(['pruefen']);
  });

  it('keine Antwort beim Setzen: sagt, dass vielleicht schon das neue gilt', async () => {
    main.updateUser.mockResolvedValue({ error: { name: 'AuthRetryableFetchError', status: 0 } });
    await expect(changePassword('kim@example.com', 'altes-passwort', 'neues-passwort')).rejects.toMatchObject({ code: 'password_unknown' });
    expect(main.signOut).not.toHaveBeenCalled();
  });

  it('keine Antwort oder Serverstörung beim Prüfen: nichts geändert, passende Meldung', async () => {
    for (const [status, code] of [[0, 'offline'], [503, 'server_unavailable']] as const) {
      temporary.signInWithPassword.mockResolvedValue({ data: { user: null }, error: { name: 'AuthRetryableFetchError', status } });
      await expect(changePassword('kim@example.com', 'altes-passwort', 'neues-passwort')).rejects.toMatchObject({ code });
    }
    expect(main.updateUser).not.toHaveBeenCalled();
  });

  it('neues Passwort gilt, auch wenn das Abmelden der anderen scheitert (und sagt das)', async () => {
    main.signOut.mockResolvedValue({ error: { status: 500 } });
    expect(await changePassword('kim@example.com', 'altes-passwort', 'neues-passwort')).toEqual({ othersSignedOut: false });
  });

  it('ohne Internet wird nichts versucht', async () => {
    vi.stubGlobal('navigator', { onLine: false });
    await expect(changePassword('kim@example.com', 'a', 'b')).rejects.toMatchObject({ code: 'offline' });
    await expect(signOutOtherDevices()).rejects.toMatchObject({ code: 'offline' });
    expect(calls).toEqual([]);
  });
});

describe('Andere Geräte abmelden', () => {
  it('meldet eine ungültige eigene Sitzung, statt Erfolg vorzutäuschen', async () => {
    main.getUser.mockResolvedValue({ data: { user: null }, error: { code: 'session_not_found', status: 403 } });
    await expect(signOutOtherDevices()).rejects.toMatchObject({ code: 'session_not_found' });
    expect(calls).toEqual([]);
  });
});

describe('Eingaben und Meldungen', () => {
  const errors = (v: Record<string, string>) => {
    const r = changePasswordSchema.safeParse(v);
    return r.success ? {} : fieldErrors(r.error);
  };
  it('prüft Länge, Wiederholung und dass es ein neues ist', () => {
    expect(errors({ current: 'altes-passwort', password: 'neues-passwort', passwordRepeat: 'neues-passwort' })).toEqual({});
    expect(errors({ current: '', password: 'kurz', passwordRepeat: 'kurz' })).toMatchObject({ current: t('validation.required'), password: t('validation.passwordMin', { min: 10 }) });
    expect(errors({ current: 'altes-passwort', password: 'neues-passwort', passwordRepeat: 'anders' })).toEqual({ passwordRepeat: t('validation.passwordMismatch') });
    expect(errors({ current: 'altes-passwort', password: 'altes-passwort', passwordRepeat: 'altes-passwort' })).toEqual({ password: t('auth.error.samePassword') });
    // Der Server nimmt höchstens 72 Byte, Umlaute zählen doppelt
    const long = 'ä'.repeat(37);
    expect(errors({ current: 'altes-passwort', password: long, passwordRepeat: long })).toEqual({ password: t('validation.passwordMax') });
  });

  it('verständliche Meldungen', () => {
    expect(authErrorMessage({ code: 'offline' })).toBe(t('auth.error.noConnection'));
    expect(authErrorMessage({ code: 'session_not_found', status: 403 })).toBe(t('auth.error.sessionExpired'));
    expect(authErrorMessage({ name: 'AuthSessionMissingError', status: 400, message: 'Auth session missing!' })).toBe(t('auth.error.sessionExpired'));
    expect(authErrorMessage({ code: 'same_password', status: 422 })).toBe(t('auth.error.samePassword'));
  });
});
