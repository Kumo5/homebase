import { TransportError, type ErrorKind } from './types';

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

/**
 * Zugang für eine einzelne Anfrage: nur, wenn gerade wirklich DIESES Konto angemeldet ist. Sonst bricht der Lauf ab
 * („auth“), die Änderungen bleiben auf dem Gerät und warten auf die nächste Anmeldung.
 */
export async function ownAccessToken(
  userId: string,
  getSession: () => Promise<{ access_token: string; user: { id: string } } | null>,
  /** Zweiter Faktor eingerichtet, aber diese Sitzung hat keinen Code (secondFactor.ts) */
  needsCode: (session: { access_token: string; user: { id: string } }) => boolean = () => false,
): Promise<string> {
  const session = await getSession();
  if (session?.user.id !== userId) throw new TransportError('auth', 'Sitzung gehört nicht (mehr) zu diesem Konto');
  if (needsCode(session)) throw new TransportError('auth', 'second_factor_required');
  return session.access_token;
}
