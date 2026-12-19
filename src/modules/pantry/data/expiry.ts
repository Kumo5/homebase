/**
 * Ablaufdaten (Phase 4a). Ein Datum ist ein Kalendertag ohne Uhrzeit („2026-12-20“), gerechnet wird mit dem
 * lokalen Datum des Geräts. Entscheidung mit dem Nutzer (2026-12-16): „bald“ = in höchstens 3 Tagen.
 */

export const SOON_DAYS = 3;

export type ExpiryState = 'expired' | 'soon' | 'ok';

/** Heutiges lokales Datum als „JJJJ-MM-TT“ */
export function localToday(now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** Tage von `today` bis `date` (beide „JJJJ-MM-TT“): morgen = 1, gestern = −1 */
export function daysUntil(date: string, today: string): number {
  const toUtc = (d: string) => {
    const [y, m, day] = d.split('-').map(Number);
    return Date.UTC(y!, m! - 1, day!);
  };
  return Math.round((toUtc(date) - toUtc(today)) / 86_400_000);
}

/** `date` plus `days` Tage (beide als Kalendertag „JJJJ-MM-TT“) */
export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split('-').map(Number);
  return localToday(new Date(y!, m! - 1, d! + days));
}

/** Kalendertag (lokal) eines Zeitstempels, z. B. created_at → „2026-12-19“ */
export function localDateOf(timestamp: string): string {
  return localToday(new Date(timestamp));
}

/** Vorschlag fürs Ablaufdatum: Tag der Aufnahme + Haltbarkeit; ohne Haltbarkeit null */
export function suggestedExpiry(storedOn: string, shelfLifeDays: number | null | undefined): string | null {
  return shelfLifeDays && shelfLifeDays > 0 ? addDays(storedOn, shelfLifeDays) : null;
}

/** abgelaufen (vor heute), bald (heute bis in 3 Tagen), ok; ohne Datum: null */
export function expiryState(expiresOn: string | null | undefined, today: string): ExpiryState | null {
  if (!expiresOn) return null;
  const days = daysUntil(expiresOn, today);
  if (days < 0) return 'expired';
  if (days <= SOON_DAYS) return 'soon';
  return 'ok';
}

/** Läuft ab oder ist abgelaufen? (Filter „Läuft bald ab“, Startseite) */
export function needsAttention(expiresOn: string | null | undefined, today: string): boolean {
  const state = expiryState(expiresOn, today);
  return state === 'expired' || state === 'soon';
}
