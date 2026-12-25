import { beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '@/shared/i18n';
import { ownAccessToken } from '@/shared/sync/session';
import { authErrorMessage } from './auth';
import { readStoredUser } from './AuthProvider';
import { codeSchema } from './schemas';
import { assertSecondFactor, needsCode, qrDataUrl, removeAuthenticator, secondFactorCount, startEnrollment, startSignIn } from './secondFactor';

const token = (claims: object) => `x.${btoa(JSON.stringify(claims))}.x`;
const totp = (id: string, status = 'verified') => ({ id, status, factor_type: 'totp', friendly_name: id });
const wrong = { error: { code: 'mfa_verification_failed', status: 422 } };

const main = {
  getSession: vi.fn(),
  getUser: vi.fn(),
  setSession: vi.fn(),
  refreshSession: vi.fn(),
  mfa: { listFactors: vi.fn(), enroll: vi.fn(), unenroll: vi.fn(), challenge: vi.fn(), verify: vi.fn() },
};
const temporary = { signInWithPassword: vi.fn(), signOut: vi.fn(), getSession: vi.fn(), mfa: { challengeAndVerify: vi.fn() } };
vi.mock('@/shared/supabase/client', () => ({
  AUTH_STORAGE_KEY: 'homebase.auth',
  getSupabase: () => ({ auth: main }),
  createTemporaryClient: () => ({ auth: temporary }),
}));

const signedIn = (factors?: object[]) =>
  temporary.signInWithPassword.mockResolvedValue({
    data: { user: { id: 'u1', factors }, session: { access_token: 'aal1', refresh_token: 'r1' } },
    error: null,
  });

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal('navigator', { onLine: true });
  main.setSession.mockResolvedValue({ error: null });
  main.refreshSession.mockResolvedValue({ error: null });
  main.getSession.mockResolvedValue({ data: { session: { access_token: token({ aal: 'aal1' }), user: { id: 'u1' } } }, error: null });
  main.mfa.unenroll.mockResolvedValue({ error: null });
  main.mfa.challenge.mockResolvedValue({ data: { id: 'c1' }, error: null });
  temporary.signOut.mockResolvedValue({ error: null });
  temporary.getSession.mockResolvedValue({ data: { session: { access_token: 'aal2', refresh_token: 'r2' } } });
  signedIn();
});

describe('Sitzung ohne Code', () => {
  const session = (aal: string | undefined, factors?: object[]) => ({ access_token: token(aal ? { aal } : {}), user: { id: 'u1', email: 'kim@example.com', factors } });
  it('fehlt der Code nur, wenn ein bestätigter Faktor da ist', () => {
    expect(needsCode(session('aal1'))).toBe(false);
    expect(needsCode(session('aal1', [totp('a', 'unverified')]))).toBe(false);
    expect(needsCode(session('aal1', [{ ...totp('a'), factor_type: 'recovery_code' }]))).toBe(false);
    expect(needsCode(session('aal2', [totp('a')]))).toBe(false);
    expect(needsCode(session('aal1', [totp('a')]))).toBe(true);
    expect(needsCode(session(undefined, [totp('a')]))).toBe(true);
    expect(needsCode({ access_token: 'kaputt', user: { factors: [totp('a')] } })).toBe(true);
    expect(needsCode(null)).toBe(false);
  });

  it('zählt beim Start wie eine abgelaufene Anmeldung', () => {
    const storage = (value: object) => ({ getItem: () => JSON.stringify(value) });
    expect(readStoredUser(storage(session('aal1')))).toEqual({ id: 'u1', email: 'kim@example.com' });
    expect(readStoredUser(storage(session('aal2', [totp('a')])))).toEqual({ id: 'u1', email: 'kim@example.com' });
    expect(readStoredUser(storage(session('aal1', [totp('a')])))).toBeNull();
    expect(secondFactorCount(storage(session('aal2', [totp('a'), totp('b')])))).toBe(2);
    expect(secondFactorCount({ getItem: () => null })).toBe(0);
  });

  it('gibt dem Abgleich keinen Zugang', async () => {
    await expect(ownAccessToken('u1', async () => session('aal1', [totp('a')]), needsCode)).rejects.toMatchObject({ kind: 'auth' });
    await expect(ownAccessToken('u1', async () => session('aal2', [totp('a')]), needsCode)).resolves.toBeTruthy();
  });

  it('fragt vor dem Löschen von Fotos den Server: dort neuer Faktor → „auth“', async () => {
    const client = { auth: main } as never;
    main.getUser.mockResolvedValue({ data: { user: { factors: [] } }, error: null });
    await expect(assertSecondFactor(client)).resolves.toBeUndefined();
    main.getUser.mockResolvedValue({ data: { user: { factors: [totp('a')] } }, error: null });
    await expect(assertSecondFactor(client)).rejects.toMatchObject({ kind: 'auth' });
    main.getUser.mockResolvedValue({ data: { user: null }, error: { status: 0, message: 'Failed to fetch' } });
    await expect(assertSecondFactor(client)).rejects.toMatchObject({ kind: 'offline' });
    main.getUser.mockResolvedValue({ data: { user: null }, error: { status: 503, message: 'x' } });
    await expect(assertSecondFactor(client)).rejects.toMatchObject({ kind: 'transient' });
  });
});

describe('Anmelden', () => {
  it('ohne zweiten Faktor: sofort fertig', async () => {
    expect(await startSignIn('kim@example.com', 'pw')).toBeNull();
    expect(main.setSession).toHaveBeenCalledWith({ access_token: 'aal1', refresh_token: 'r1' });
  });

  it('mit zweitem Faktor: Gerät bekommt die Sitzung erst nach dem richtigen Code', async () => {
    signedIn([totp('a'), totp('b')]);
    const step = await startSignIn('kim@example.com', 'pw');
    expect(main.setSession).not.toHaveBeenCalled();

    temporary.mfa.challengeAndVerify.mockResolvedValue(wrong);
    await expect(step!.submit('000000')).rejects.toMatchObject({ code: 'mfa_verification_failed' });
    expect(temporary.mfa.challengeAndVerify).toHaveBeenCalledTimes(2);
    expect(main.setSession).not.toHaveBeenCalled();

    // Der Code gehört zur zweiten App
    temporary.mfa.challengeAndVerify.mockImplementation(async ({ factorId }) => (factorId === 'b' ? { error: null } : wrong));
    await step!.submit('123456');
    expect(main.setSession).toHaveBeenCalledWith({ access_token: 'aal2', refresh_token: 'r2' });
  });

  it('Funkloch nach dem Code: Der nächste Versuch braucht keinen neuen', async () => {
    signedIn([totp('a')]);
    const step = await startSignIn('kim@example.com', 'pw');
    temporary.mfa.challengeAndVerify.mockResolvedValue({ error: null });
    main.setSession.mockResolvedValueOnce({ error: { name: 'AuthRetryableFetchError', status: 0 } });
    await expect(step!.submit('123456')).rejects.toMatchObject({ code: 'offline' });
    await step!.submit('123456');
    expect(temporary.mfa.challengeAndVerify).toHaveBeenCalledTimes(1);
    expect(main.setSession).toHaveBeenCalledTimes(2);
  });

  it('andere Fehler (zu viele Versuche) werden nicht als falscher Code gemeldet', async () => {
    signedIn([totp('a'), totp('b')]);
    const step = await startSignIn('kim@example.com', 'pw');
    temporary.mfa.challengeAndVerify.mockResolvedValue({ error: { code: 'over_request_rate_limit', status: 429 } });
    await expect(step!.submit('123456')).rejects.toMatchObject({ status: 429 });
    expect(temporary.mfa.challengeAndVerify).toHaveBeenCalledTimes(1);
  });
});

describe('Einrichten und Entfernen', () => {
  it('falsches Passwort: nichts passiert', async () => {
    temporary.signInWithPassword.mockResolvedValue({ data: { user: null }, error: { code: 'invalid_credentials', status: 400 } });
    await expect(startEnrollment('kim@example.com', 'x', 'Handy')).rejects.toMatchObject({ code: 'invalid_credentials' });
    await expect(removeAuthenticator('kim@example.com', 'x', 'a')).rejects.toMatchObject({ code: 'invalid_credentials' });
    expect(main.mfa.enroll).not.toHaveBeenCalled();
    expect(main.mfa.unenroll).not.toHaveBeenCalled();
  });

  it('räumt nur unbestätigte Reste weg, nie eine eingerichtete App', async () => {
    main.mfa.listFactors.mockResolvedValue({ data: { all: [totp('echt'), totp('rest', 'unverified')] }, error: null });
    main.mfa.enroll.mockResolvedValue({ data: { id: 'neu', totp: { qr_code: 'data:image/svg+xml;utf-8,<svg/>', secret: 'ABCD', uri: 'otpauth://x' } }, error: null });
    main.mfa.verify.mockResolvedValue({ error: null });
    const enrollment = await startEnrollment('kim@example.com', 'pw', 'Handy');
    expect(main.mfa.unenroll.mock.calls).toEqual([[{ factorId: 'rest' }]]);
    await enrollment.confirm('123456');
    expect(main.mfa.verify).toHaveBeenCalledWith({ factorId: 'neu', challengeId: 'c1', code: '123456' });
  });

  it('Antwort beim Einschalten verloren: nachsehen statt „fehlgeschlagen“', async () => {
    const list = (...all: object[]) => ({ data: { all }, error: null });
    const lost = { error: { name: 'AuthRetryableFetchError', status: 0 } };
    main.mfa.listFactors.mockResolvedValueOnce(list());
    main.mfa.enroll.mockResolvedValue({ data: { id: 'neu', totp: { qr_code: '', secret: '', uri: '' } }, error: null });
    const enrollment = await startEnrollment('kim@example.com', 'pw', 'Handy');
    main.mfa.verify.mockResolvedValue(lost);
    main.mfa.listFactors.mockResolvedValueOnce({ data: null, ...lost });
    await expect(enrollment.confirm('123456')).rejects.toMatchObject({ code: 'two_factor_unknown' });
    // wieder Netz, der Faktor gilt schon: fertig, ohne neuen Code
    main.mfa.listFactors.mockResolvedValueOnce(list(totp('neu')));
    await enrollment.confirm('123456');
    expect(main.mfa.verify).toHaveBeenCalledTimes(1);
  });

  it('Entfernen: schon weg zählt als erledigt', async () => {
    main.mfa.unenroll.mockResolvedValue({ error: { code: 'mfa_factor_not_found', status: 404 } });
    await expect(removeAuthenticator('kim@example.com', 'pw', 'a')).resolves.toBeUndefined();
  });

  it('QR-Bild bleibt auch mit „#“ im Inhalt ganz', () => {
    const svg = '<svg style="fill:#000"></svg>';
    const url = qrDataUrl(`data:image/svg+xml;utf-8,${svg}`);
    expect(url).not.toContain('#');
    expect(decodeURIComponent(url.slice(url.indexOf(',') + 1))).toBe(svg);
  });
});

describe('Code und Meldungen', () => {
  it('nimmt 6 Ziffern, auch mit Leerzeichen', () => {
    expect(codeSchema.parse({ code: ' 123 456' })).toEqual({ code: '123456' });
    for (const code of ['', '12345', '1234567', '12a456']) expect(codeSchema.safeParse({ code }).success).toBe(false);
  });
  it('verständlich', () => {
    expect(authErrorMessage({ code: 'mfa_verification_failed', status: 422 })).toBe(t('auth.error.wrongCode'));
    expect(authErrorMessage({ code: 'insufficient_aal', status: 403 })).toBe(t('auth.error.sessionExpired'));
  });
});
