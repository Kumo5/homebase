/**
 * Zeitstempel-Hilfen für den Sync.
 * Geräte schreiben ISO-Zeiten mit Millisekunden ("…T10:00:00.123Z"), Postgres liefert
 * Mikrosekunden und "+00:00" ("…T10:00:00.123456+00:00"). Deshalb nie als Text vergleichen.
 */

/** Zeitpunkt in Mikrosekunden seit 1970 (genau genug für Server-Zeitstempel). */
export function toMicros(ts: string): number {
  const match = /^(.*T\d{2}:\d{2}:\d{2})(?:\.(\d+))?(.*)$/.exec(ts);
  if (!match) return Date.parse(ts) * 1000;
  const [, base, fraction = '', zone] = match;
  const seconds = Date.parse(`${base}${zone || 'Z'}`);
  const micros = Number((fraction + '000000').slice(0, 6));
  return seconds * 1000 + micros;
}

/** Vergleich: negativ = a früher, 0 = gleich, positiv = a später. */
export function compareTs(a: string, b: string): number {
  return toMicros(a) - toMicros(b);
}

/** Überlappung beim Download (docs/SYNC.md, Abschnitt 3: „cursor − 2 Minuten“). */
export const DOWNLOAD_OVERLAP_MS = 2 * 60 * 1000;

export function minusMs(ts: string, ms: number): string {
  return new Date(Math.floor(toMicros(ts) / 1000) - ms).toISOString();
}

/** Weiter voraus darf keine Änderungszeit liegen: Der Server kürzt sie (sync_before_write, Migration 0024). */
export const MAX_AHEAD_MS = 24 * 60 * 60 * 1000;

/** Sind alle Zeitpunkte einer Zeile lesbar? Postgres kennt auch „infinity“ und Jahre über 9999, daran scheiterte die Anzeige. */
export function hasValidTimes(row: Record<string, unknown>): boolean {
  return Object.entries(row).every(([key, value]) => !key.endsWith('_at') || typeof value !== 'string' || Number.isFinite(Date.parse(value)));
}

/** Feste, sehr alte Änderungszeit für automatisch angelegte Startdaten (Haushalt, Profil):
 *  Jede echte Änderung ist neuer und gewinnt. */
export const BOOTSTRAP_UPDATED_AT = '2000-01-01T00:00:00.000Z';
