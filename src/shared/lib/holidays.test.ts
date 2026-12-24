import { describe, expect, it } from 'vitest';
import { easterSunday, holidayLabel, holidayOn, holidaysOf, isRegion, REGIONS, type Region } from './holidays';

const count = (region: Region, year: number, partial = false) => [...holidaysOf(region, year).values()].filter((h) => h.partial === partial).length;

describe('Feiertage', () => {
  it('Ostersonntag, auch die frühesten und spätesten Termine', () => {
    expect([2008, 2024, 2025, 2026, 2027, 2038, 2100].map(easterSunday)).toEqual([
      '2008-03-23', '2024-03-31', '2025-04-20', '2026-04-05', '2027-03-28', '2038-04-25', '2100-03-28',
    ]);
  });

  it('Anzahl je Bundesland 2027 (ohne die nur teilweise geltenden)', () => {
    expect(Object.fromEntries(REGIONS.map((r) => [r, count(r, 2027)]))).toEqual({
      BW: 12, BY: 12, BE: 10, BB: 12, HB: 10, HH: 10, HE: 10, MV: 11, NI: 10, NW: 11, RP: 11, SL: 12, SN: 11, ST: 11, SH: 10, TH: 11,
    });
  });

  it('bewegliche Tage', () => {
    expect(holidayOn('NW', '2027-03-26')?.name).toBe('Karfreitag');
    expect(holidayOn('NW', '2027-05-06')?.name).toBe('Christi Himmelfahrt');
    expect(holidayOn('NW', '2027-05-17')?.name).toBe('Pfingstmontag');
    expect(holidayOn('NW', '2027-05-27')?.name).toBe('Fronleichnam');
    expect(['2025-11-19', '2026-11-18', '2027-11-17', '2028-11-22'].map((d) => holidayOn('SN', d)?.name)).toEqual(Array(4).fill('Buß- und Bettag'));
    expect(holidayOn('BY', '2027-11-17')).toBeNull();
  });

  it('nur in Teilen des Landes: mit Zusatz', () => {
    expect(holidayLabel(holidayOn('BY', '2027-08-15')!)).toBe('Mariä Himmelfahrt (nicht überall)');
    expect(holidayLabel(holidayOn('SL', '2027-08-15')!)).toBe('Mariä Himmelfahrt');
    expect(holidayOn('TH', '2027-05-27')?.partial).toBe(true);
  });

  it('gilt erst ab einem Jahr oder nur einmal', () => {
    expect([2018, 2019].map((y) => Boolean(holidayOn('BE', `${y}-03-08`)))).toEqual([false, true]);
    expect([2016, 2017, 2018].map((y) => Boolean(holidayOn('NI', `${y}-10-31`)))).toEqual([false, true, true]);
    expect([2017, 2018].map((y) => Boolean(holidayOn('BY', `${y}-10-31`)))).toEqual([true, false]);
    expect([2024, 2025, 2026].map((y) => Boolean(holidayOn('BE', `${y}-05-08`)))).toEqual([false, true, false]);
    expect(holidaysOf('NW', 1994).size).toBe(0);
  });

  it('zwei Feiertage an einem Tag; ohne Bundesland keine', () => {
    expect(holidayOn('HE', '2008-05-01')?.name).toBe('Tag der Arbeit, Christi Himmelfahrt');
    expect(holidayOn(null, '2027-01-01')).toBeNull();
    expect([isRegion('NW'), isRegion('XX'), isRegion(null)]).toEqual([true, false, false]);
  });
});
