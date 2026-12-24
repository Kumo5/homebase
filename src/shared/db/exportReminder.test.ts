import { describe, expect, it } from 'vitest';
import { isExportDue, NEVER, nextExportDue } from './exportReminder';

describe('Erinnerung an den Export', () => {
  it('erscheint einen Monat nach dem letzten Export', () => {
    const exportDue = nextExportDue('2026-12-24');
    expect(exportDue).toBe('2027-01-23');
    expect(isExportDue({ exportDue }, null, '2027-01-22')).toBe(false);
    expect(isExportDue({ exportDue }, null, '2027-01-23')).toBe(true);
  });
  it('zählt ohne Export ab dem Anlegen des Kontos und bleibt ohne Datum still', () => {
    expect(isExportDue({}, '2026-12-01T12:00:00.000Z', '2026-12-24')).toBe(false);
    expect(isExportDue({}, '2026-11-01T12:00:00.000Z', '2026-12-24')).toBe(true);
    expect(isExportDue({}, undefined, '2026-12-24')).toBe(false);
    expect(isExportDue({ exportDue: 'kaputt' }, undefined, '2026-12-24')).toBe(false);
  });
  it('lässt sich abschalten', () => {
    expect(isExportDue({ exportDue: NEVER }, '2020-01-01T00:00:00.000Z', '2026-12-24')).toBe(false);
  });
});
