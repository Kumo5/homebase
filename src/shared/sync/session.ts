import type { ErrorKind } from './types';

/**
 * Darf der Abgleich gerade mit dem Server reden? null = ja. Sonst der Grund, warum nicht.
 * Wichtig: Ohne Sitzung würde supabase-js still als „nicht angemeldet“ anfragen. Solche Antworten sagen nichts über
 * die Daten aus und dürfen nie verarbeitet werden.
 */
export async function sessionProblem(options: {
  online: () => boolean;
  /** erneuert die Sitzung bei Bedarf; false = keine gültige da */
  hasSession: () => Promise<boolean>;
  /** Sitzung noch gespeichert? Dann ist nur das Erneuern gescheitert (z. B. Funkloch) */
  isStored: () => boolean;
}): Promise<ErrorKind | null> {
  if (!options.online()) return 'offline';
  if (await options.hasSession().catch(() => false)) return null;
  if (!options.online()) return 'offline';
  return options.isStored() ? 'transient' : 'auth';
}
