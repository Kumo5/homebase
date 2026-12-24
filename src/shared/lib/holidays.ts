import { t, type TextKey } from '@/shared/i18n';
import { addDays, toDate } from './days';

/** Bundesländer wie in der Datenbank (households.holiday_region, Migration 0020) */
export const REGIONS = ['BW', 'BY', 'BE', 'BB', 'HB', 'HH', 'HE', 'MV', 'NI', 'NW', 'RP', 'SL', 'SN', 'ST', 'SH', 'TH'] as const;
export type Region = (typeof REGIONS)[number];

export const isRegion = (value: unknown): value is Region => REGIONS.some((r) => r === value);

/** `partial`: gilt nur in einem Teil des Bundeslands */
export type Holiday = { name: string; partial: boolean };

/** Vorher galten teils andere Regeln (Buß- und Bettag); ältere Jahre zeigen deshalb keine Feiertage */
export const FIRST_HOLIDAY_YEAR = 1995;

type Rule = {
  key: TextKey;
  /** fester Tag „MM-TT“ oder Abstand zum Ostersonntag */
  on: string | number;
  /** fehlt = überall */
  regions?: readonly Region[];
  /** Hier nur in einzelnen Gemeinden */
  partial?: readonly Region[];
  /** erst ab diesem Jahr */
  since?: number;
  /** nur in diesen Jahren */
  only?: readonly number[];
};

/** Gesetzliche Feiertage nach den Feiertagsgesetzen der Länder (Stand 2026) */
const RULES: readonly Rule[] = [
  { key: 'holiday.neujahr', on: '01-01' },
  { key: 'holiday.dreikoenige', on: '01-06', regions: ['BW', 'BY', 'ST'] },
  { key: 'holiday.frauentag', on: '03-08', regions: ['BE'], since: 2019 },
  { key: 'holiday.frauentag', on: '03-08', regions: ['MV'], since: 2023 },
  { key: 'holiday.karfreitag', on: -2 },
  { key: 'holiday.ostersonntag', on: 0, regions: ['BB'] },
  { key: 'holiday.ostermontag', on: 1 },
  { key: 'holiday.arbeit', on: '05-01' },
  { key: 'holiday.befreiung', on: '05-08', regions: ['BE'], only: [2020, 2025] },
  { key: 'holiday.himmelfahrt', on: 39 },
  { key: 'holiday.pfingstsonntag', on: 49, regions: ['BB'] },
  { key: 'holiday.pfingstmontag', on: 50 },
  { key: 'holiday.volksaufstand', on: '06-17', regions: ['BE'], only: [2028] },
  { key: 'holiday.fronleichnam', on: 60, regions: ['BW', 'BY', 'HE', 'NW', 'RP', 'SL'], partial: ['SN', 'TH'] },
  { key: 'holiday.friedensfest', on: '08-08', regions: [], partial: ['BY'] },
  { key: 'holiday.mariaehimmelfahrt', on: '08-15', regions: ['SL'], partial: ['BY'] },
  { key: 'holiday.weltkindertag', on: '09-20', regions: ['TH'], since: 2019 },
  { key: 'holiday.einheit', on: '10-03' },
  { key: 'holiday.reformation', on: '10-31', regions: ['BB', 'MV', 'SN', 'ST', 'TH'] },
  { key: 'holiday.reformation', on: '10-31', regions: ['HB', 'HH', 'NI', 'SH'], since: 2018 },
  // 500 Jahre Reformation: einmal in ganz Deutschland
  { key: 'holiday.reformation', on: '10-31', regions: ['BW', 'BY', 'BE', 'HB', 'HH', 'HE', 'NI', 'NW', 'RP', 'SL', 'SH'], only: [2017] },
  { key: 'holiday.allerheiligen', on: '11-01', regions: ['BW', 'BY', 'NW', 'RP', 'SL'] },
  { key: 'holiday.weihnachten1', on: '12-25' },
  { key: 'holiday.weihnachten2', on: '12-26' },
];

/** Ostersonntag im gregorianischen Kalender (Meeus/Jones/Butcher) */
export function easterSunday(year: number): string {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const n = h + l - 7 * m + 114;
  return `${year}-${String(Math.floor(n / 31)).padStart(2, '0')}-${String((n % 31) + 1).padStart(2, '0')}`;
}

/** Buß- und Bettag: der Mittwoch vor dem 23. November */
function repentanceDay(year: number): string {
  const last = `${year}-11-22`;
  return addDays(last, -((toDate(last).getDay() + 4) % 7));
}

const cache = new Map<string, ReadonlyMap<string, Holiday>>();

/** Feiertage eines Jahres, Tag → Name. Rein gerechnet, funktioniert also auch ohne Internet. */
export function holidaysOf(region: Region, year: number): ReadonlyMap<string, Holiday> {
  const id = `${region}${year}`;
  const known = cache.get(id);
  if (known) return known;
  const days = new Map<string, Holiday>();
  const add = (day: string, key: TextKey, partial: boolean) => {
    // Fallen zwei auf einen Tag (1. Mai und Christi Himmelfahrt 2008), stehen beide da
    const other = days.get(day);
    days.set(day, { name: other ? `${other.name}, ${t(key)}` : t(key), partial: partial && (other?.partial ?? true) });
  };
  if (year >= FIRST_HOLIDAY_YEAR) {
    const easter = easterSunday(year);
    for (const rule of RULES) {
      if ((rule.since && year < rule.since) || (rule.only && !rule.only.includes(year))) continue;
      const full = !rule.regions || rule.regions.includes(region);
      if (!full && !rule.partial?.includes(region)) continue;
      add(typeof rule.on === 'number' ? addDays(easter, rule.on) : `${year}-${rule.on}`, rule.key, !full);
    }
    if (region === 'SN') add(repentanceDay(year), 'holiday.bussbettag', false);
  }
  cache.set(id, days);
  return days;
}

export function holidayOn(region: Region | null, day: string): Holiday | null {
  return region ? (holidaysOf(region, Number(day.slice(0, 4))).get(day) ?? null) : null;
}

/** „Fronleichnam (nicht überall)“ */
export function holidayLabel(holiday: Holiday): string {
  return holiday.partial ? t('holiday.partial', { name: holiday.name }) : holiday.name;
}
