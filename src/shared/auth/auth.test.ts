import { describe, expect, it } from 'vitest';
import { t } from '@/shared/i18n';
import { personalHouseholdId, personalMembershipId } from '@/shared/household/ids';
import { authErrorMessage } from './auth';
import { readStoredUser } from './AuthProvider';

describe('Fehlermeldungen beim Anmelden', () => {
  it('übersetzt bekannte Supabase-Fehler', () => {
    expect(authErrorMessage({ code: 'invalid_credentials', status: 400 })).toBe(t('auth.error.invalidCredentials'));
    expect(authErrorMessage({ code: 'email_not_confirmed' })).toBe(t('auth.error.emailNotConfirmed'));
    expect(authErrorMessage({ code: 'signup_disabled' })).toBe(t('auth.error.signupDisabled'));
    expect(authErrorMessage({ code: 'over_email_send_rate_limit' })).toBe(t('auth.error.rateLimit'));
  });

  it('erkennt fehlende Verbindung', () => {
    expect(authErrorMessage({ name: 'AuthRetryableFetchError', status: 0, message: 'Failed to fetch' })).toBe(
      t('auth.error.offline'),
    );
  });

  it('unbekannte Fehler → allgemeine Meldung', () => {
    expect(authErrorMessage(new Error('???'))).toBe(t('error.unknown'));
    expect(authErrorMessage(undefined)).toBe(t('error.unknown'));
  });
});

describe('Gespeicherte Sitzung (offline angemeldet bleiben)', () => {
  const storage = (value: string | null) => ({ getItem: () => value });

  it('liest Nutzer-ID und E-Mail', () => {
    const raw = JSON.stringify({ access_token: 'x', user: { id: 'u1', email: 'a@b.de' } });
    expect(readStoredUser(storage(raw))).toEqual({ id: 'u1', email: 'a@b.de' });
  });

  it('ohne oder mit kaputter Sitzung: nicht angemeldet', () => {
    expect(readStoredUser(storage(null))).toBeNull();
    expect(readStoredUser(storage('{kaputt'))).toBeNull();
    expect(readStoredUser(storage('{"user":{}}'))).toBeNull();
  });
});

describe('Feste Haushalts-IDs', () => {
  it('stimmt mit der Datenbank-Funktion überein (uuid_generate_v5, Wert aus Supabase geprüft)', () => {
    expect(personalHouseholdId('aaaaaaaa-0000-4000-8000-000000000001')).toBe('28f30ee1-9296-5d3a-b305-1b458081b7e4');
  });

  it('ist je Nutzer gleich und für verschiedene Nutzer verschieden', () => {
    const a = 'aaaaaaaa-0000-4000-8000-000000000001';
    expect(personalHouseholdId(a)).toBe(personalHouseholdId(a.toUpperCase()));
    expect(personalHouseholdId(a)).not.toBe(personalHouseholdId('bbbbbbbb-0000-4000-8000-000000000002'));
    expect(personalMembershipId(a)).not.toBe(personalHouseholdId(a));
  });
});
