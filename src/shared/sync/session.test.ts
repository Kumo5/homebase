import { describe, expect, it, vi } from 'vitest';
import { sessionProblem } from './session';

const yes = async () => true;
const no = async () => false;

describe('Abgleich nur mit gültiger Sitzung', () => {
  it('gültige Sitzung: los', async () => {
    expect(await sessionProblem({ online: () => true, hasSession: yes, isStored: () => true })).toBeNull();
  });

  it('offline: gar nicht erst versuchen, die Sitzung zu erneuern', async () => {
    const hasSession = vi.fn(no);
    expect(await sessionProblem({ online: () => false, hasSession, isStored: () => true })).toBe('offline');
    expect(hasSession).not.toHaveBeenCalled();
  });

  it('Sitzung ungültig: neu anmelden, keine Anfrage ohne Anmeldung', async () => {
    expect(await sessionProblem({ online: () => true, hasSession: no, isStored: () => false })).toBe('auth');
  });

  it('Erneuern scheitert nur vorübergehend (Funkloch, Serverfehler): still wiederholen', async () => {
    const broken = async () => Promise.reject(new Error('x'));
    expect(await sessionProblem({ online: () => true, hasSession: no, isStored: () => true })).toBe('transient');
    expect(await sessionProblem({ online: () => true, hasSession: broken, isStored: () => true })).toBe('transient');
  });
});
