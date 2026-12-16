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
