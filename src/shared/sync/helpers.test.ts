import { describe, expect, it } from 'vitest';
import { nextUpdatedAt } from '@/shared/db/repository';
import { backoffDelay } from './backoff';
import { indicatorView } from './indicator';
import { phaseFromResult } from './status';
import { classifyError } from './supabaseTransport';
import { compareTs, hasValidTimes, minusMs, toMicros } from './time';

describe('Zeitstempel', () => {
  it('vergleicht Geräte- und Server-Format richtig', () => {
    expect(compareTs('2026-03-01T10:00:00.123Z', '2026-03-01T10:00:00.123+00:00')).toBe(0);
    expect(compareTs('2026-03-01T10:00:00.1234+00:00', '2026-03-01T10:00:00.123456+00:00')).toBeLessThan(0);
    expect(compareTs('2026-03-01T10:00:00+00:00', '2026-03-01T10:00:00.5+00:00')).toBeLessThan(0);
    expect(compareTs('2026-03-01T11:00:00+01:00', '2026-03-01T10:00:00Z')).toBe(0);
  });

  it('rechnet Mikrosekunden und zieht die Überlappung ab', () => {
    expect(toMicros('1970-01-01T00:00:01.000001+00:00')).toBe(1_000_001);
    expect(minusMs('2026-03-01T10:02:00.5+00:00', 120_000)).toBe('2026-03-01T10:00:00.500Z');
  });

  it('unlesbare Zeiten vom Server fallen auf und blockieren keine eigene Änderung', () => {
    const now = new Date('2026-03-01T10:00:00.000Z');
    for (const bad of ['infinity', '-infinity', '10000-01-01T00:00:00+00:00']) {
      expect(hasValidTimes({ completed_at: bad })).toBe(false);
      expect(nextUpdatedAt(bad, now)).toBe('2026-03-01T10:00:00.000Z');
    }
    expect(hasValidTimes({ completed_at: '2026-03-01T10:00:00.123456+00:00', deleted_at: null, name: 'infinity' })).toBe(true);
  });

  it('nächste Änderungszeit liegt nie vor der bisherigen Fassung', () => {
    const now = new Date('2026-03-01T10:00:00.000Z');
    expect(nextUpdatedAt(undefined, now)).toBe('2026-03-01T10:00:00.000Z');
    expect(nextUpdatedAt('2026-03-01T09:00:00.000Z', now)).toBe('2026-03-01T10:00:00.000Z');
    // vorige Fassung von einem Gerät mit vorgehender Uhr → 1 ms danach
    expect(nextUpdatedAt('2026-03-01T10:05:00.000Z', now)).toBe('2026-03-01T10:05:00.001Z');
  });
});

describe('Wartezeit nach Fehlern', () => {
  it('5 s, 10 s, 20 s … höchstens 5 Minuten', () => {
    expect(backoffDelay(0)).toBe(0);
    expect(backoffDelay(1)).toBe(5_000);
    expect(backoffDelay(2)).toBe(10_000);
    expect(backoffDelay(3)).toBe(20_000);
    expect(backoffDelay(20)).toBe(300_000);
  });
});

describe('Fehler von Supabase einordnen', () => {
  it.each([
    [0, undefined, 'TypeError: Failed to fetch', 'offline'],
    [401, 'PGRST301', 'JWT expired', 'auth'],
    [503, undefined, 'Service Unavailable', 'transient'],
    [429, undefined, 'Too many requests', 'transient'],
    [403, '42501', 'new row violates row-level security policy', 'permanent'],
    [409, '23503', 'foreign key violation', 'permanent'],
    [406, 'PGRST106', 'The schema must be one of the following', 'permanent'],
  ] as const)('Status %s / %s → %s', (status, code, message, expected) => {
    expect(classifyError(status, code, message)).toBe(expected);
  });
});

describe('Sync-Anzeige', () => {
  const result = { uploaded: 0, downloaded: 0, conflicts: 0 };
  it('leitet den Zustand aus dem Ergebnis ab', () => {
    expect(phaseFromResult({ ...result, ok: true }, 0)).toBe('ok');
    expect(phaseFromResult({ ...result, ok: false, errorKind: 'offline' }, 0)).toBe('offline');
    expect(phaseFromResult({ ...result, ok: false, errorKind: 'auth' }, 0)).toBe('auth');
    // dauerhafte Fehler erst nach 5 Versuchen sichtbar
    expect(phaseFromResult({ ...result, ok: false, errorKind: 'permanent' }, 2)).toBe('waiting');
    expect(phaseFromResult({ ...result, ok: false, errorKind: 'permanent' }, 5)).toBe('error');
  });

  it('zeigt wartende Änderungen, wenn sonst alles gut ist', () => {
    expect(indicatorView('ok', 0).label).toBe('sync.status.ok');
    expect(indicatorView('ok', 3).label).toBe('sync.status.pending');
    expect(indicatorView('offline', 3).label).toBe('sync.status.offline');
    expect(indicatorView('error', 0).tone).toBe('danger');
  });
});
