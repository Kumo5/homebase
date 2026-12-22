import type { SupabaseClient } from '@supabase/supabase-js';
import { TransportError, type AcceptedRow, type ErrorKind, type SyncRow, type SyncTransport } from './types';

type PostgrestLikeError = { message: string; code?: string; details?: string | null; hint?: string | null };

/**
 * Ordnet Fehler von Supabase ein:
 * - offline:   keine Verbindung (Status 0, „Failed to fetch“)
 * - auth:      Sitzung abgelaufen/ungültig → nach erneuter Anmeldung weiter
 * - transient: Server gerade nicht erreichbar/überlastet/pausiert → still wiederholen
 * - permanent: Daten oder Rechte passen nicht → nach mehreren Versuchen sichtbar anzeigen
 */
export function classifyError(status: number, code: string | undefined, message: string): ErrorKind {
  if (status === 0 || /failed to fetch|networkerror|network request failed|load failed/i.test(message)) {
    return 'offline';
  }
  if (status === 401 || code === 'PGRST301' || code === 'PGRST302' || code === 'PGRST303' || /jwt expired/i.test(message)) {
    return 'auth';
  }
  if (status === 408 || status === 425 || status === 429 || status >= 500) return 'transient';
  return 'permanent';
}

function toTransportError(error: PostgrestLikeError, status: number): TransportError {
  return new TransportError(classifyError(status, error.code, error.message), error.message, {
    code: error.code,
    status,
    cause: error,
  });
}

/** Text für Filter in PostgREST-„or“-Ausdrücken (Zeitstempel enthalten „:“ und „+“) */
function quote(value: string): string {
  return `"${value.replace(/"/g, '\\"')}"`;
}

/**
 * Der echte Weg zum Server: Supabase (Schema homebase). Nur die Sync-Engine benutzt ihn.
 * `accessToken` liefert vor JEDER Anfrage den Zugang des Kontos, dem die lokale Datenbank gehört, und wirft, wenn
 * inzwischen (in einem anderen Tab) ein anderes Konto angemeldet ist. Die Anfrage läuft genau mit diesem Zugang:
 * So kann Privates auch bei einem Kontowechsel mitten im Lauf nie unter dem falschen Konto landen.
 */
export function createSupabaseTransport(client: SupabaseClient, accessToken: () => Promise<string>): SyncTransport {
  const authorization = async () => `Bearer ${await accessToken()}`;
  return {
    async upsert(table, rows) {
      const bearer = await authorization();
      const { data, error, status } = await client
        .from(table)
        .upsert(rows, { onConflict: 'id' })
        .select('id, updated_at, server_updated_at')
        .setHeader('Authorization', bearer);
      if (error) throw toTransportError(error, status);
      return (data ?? []) as AcceptedRow[];
    },

    async fetchChanges(table, { since, after, limit, householdId }) {
      const bearer = await authorization();
      let query = client.from(table).select('*');
      if (householdId) query = query.eq('household_id', householdId);
      if (after) {
        query = query.or(
          `server_updated_at.gt.${quote(after.ts)},and(server_updated_at.eq.${quote(after.ts)},id.gt.${after.id})`,
        );
      } else if (since) {
        query = query.gt('server_updated_at', since);
      }
      const { data, error, status } = await query
        .order('server_updated_at', { ascending: true })
        .order('id', { ascending: true })
        .limit(limit)
        .setHeader('Authorization', bearer);
      if (error) throw toTransportError(error, status);
      return (data ?? []) as SyncRow[];
    },

    async fetchRows(table, ids) {
      if (!ids.length) return [];
      const { data, error, status } = await client
        .from(table)
        .select('*')
        .in('id', ids)
        .setHeader('Authorization', await authorization());
      if (error) throw toTransportError(error, status);
      return (data ?? []) as SyncRow[];
    },
  };
}
