/** Wartezeit nach Fehlern (docs/SYNC.md, Abschnitt 6): 5 s, 10 s, 20 s … höchstens 5 Minuten. */
export const BACKOFF_START_MS = 5_000;
export const BACKOFF_MAX_MS = 5 * 60_000;

/** Ab so vielen dauerhaften Fehlversuchen wird ein Fehler sichtbar angezeigt. */
export const VISIBLE_ERROR_ATTEMPTS = 5;

export function backoffDelay(attempts: number): number {
  if (attempts <= 0) return 0;
  return Math.min(BACKOFF_START_MS * 2 ** (attempts - 1), BACKOFF_MAX_MS);
}
