import { describe, expect, it, vi } from 'vitest';
import { deleteFailureText, deleteOwnAccount, mayHaveStarted, type DeleteFailure } from './deleteAccount';

const online = () => true;
const httpError = (status: number, body: string) => ({
  data: null,
  error: Object.assign(new Error('http'), { context: new Response(body, { status }) }),
});
const answer = (status: number, error: string) => async () => httpError(status, JSON.stringify({ error }));

describe('Konto löschen: Antwort der Serverfunktion', () => {
  it('ok = gelöscht', async () => {
    const invoke = vi.fn(async () => ({ data: { ok: true }, error: null }));
    expect(await deleteOwnAccount('geheim', '', invoke, online)).toBe('deleted');
    expect(invoke).toHaveBeenCalledWith('geheim', '');
  });

  it('zweiter Versuch nach verlorener Antwort: Konto ist schon weg = gelöscht', async () => {
    expect(await deleteOwnAccount('x', '', answer(410, 'account_gone'), online)).toBe('deleted');
  });

  it.each<[number, DeleteFailure]>([
    [400, 'wrong_password'],
    [400, 'code_required'],
    [400, 'wrong_code'],
    [401, 'not_signed_in'],
    [409, 'last_owner'],
    [429, 'too_many_attempts'],
    [500, 'incomplete'],
    [500, 'server_error'],
  ])('%i %s wird durchgereicht', async (status, key) => {
    expect(await deleteOwnAccount('x', '', answer(status, key), online)).toBe(key);
  });

  it('ohne Internet wird nichts abgeschickt', async () => {
    const invoke = vi.fn();
    expect(await deleteOwnAccount('x', '', invoke, () => false)).toBe('offline');
    expect(invoke).not.toHaveBeenCalled();
  });

  it('keine oder unverständliche Antwort: Stand unklar, nie „nichts gelöscht“ behaupten', async () => {
    const lost = async () => ({ data: null, error: Object.assign(new Error('x'), { context: new TypeError('fetch') }) });
    expect(await deleteOwnAccount('x', '', lost, online)).toBe('no_answer');
    expect(await deleteOwnAccount('x', '', async () => Promise.reject(new Error('x')), online)).toBe('no_answer');
    expect(await deleteOwnAccount('x', '', async () => httpError(504, '<html>'), online)).toBe('no_answer');
    expect(await deleteOwnAccount('x', '', answer(500, 'constructor'), online)).toBe('no_answer');
    expect(await deleteOwnAccount('x', '', async () => ({ data: null, error: null }), online)).toBe('no_answer');
    expect(deleteFailureText('no_answer', false)).not.toContain('nichts gelöscht');
  });

  it('nach einem Versuch mit unklarem Ausgang behauptet keine Meldung mehr, es sei nichts gelöscht', () => {
    const all: DeleteFailure[] = [
      'wrong_password', 'too_many_attempts', 'last_owner', 'not_signed_in', 'offline', 'no_answer', 'incomplete', 'server_error',
    ];
    for (const kind of all) expect(deleteFailureText(kind, true)).not.toContain('nichts gelöscht');
    expect(deleteFailureText('offline', false)).toContain('nichts gelöscht');
    expect(all.filter(mayHaveStarted)).toEqual(['no_answer', 'incomplete']);
  });
});
