import { t, type TextKey } from '@/shared/i18n';

/**
 * Zentrale Fehlerbehandlung: Jeder Fehler wird hier in eine verständliche deutsche Meldung übersetzt.
 * Module werfen bei bekannten Problemen einen AppError mit passendem Text-Schlüssel.
 */
export class AppError extends Error {
  readonly textKey: TextKey;

  constructor(textKey: TextKey, options?: { cause?: unknown }) {
    super(textKey, options);
    this.name = 'AppError';
    this.textKey = textKey;
  }
}

export function toUserMessage(error: unknown): string {
  if (error instanceof AppError) return t(error.textKey);

  if (error instanceof DOMException && error.name === 'QuotaExceededError') {
    return t('error.storageFull');
  }

  // fetch() meldet fehlende Verbindung als TypeError („Failed to fetch“ / „NetworkError …“)
  if (error instanceof TypeError && /fetch|network/i.test(error.message)) {
    return t('error.offline');
  }

  return t('error.unknown');
}

/** Für die Entwicklerkonsole: technische Details behalten, ohne sie dem Nutzer zu zeigen. */
export function reportError(error: unknown, context?: string): void {
  console.error(`[HOMEBASE${context ? ` · ${context}` : ''}]`, error);
}
