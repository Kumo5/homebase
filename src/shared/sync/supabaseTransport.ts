import type { SupabaseClient } from '@supabase/supabase-js';
import { TransportError, type ErrorKind, type SyncRow, type SyncTransport } from './types';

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

/** Der echte Weg zum Server: Supabase (Schema homebase). Nur die Sync-Engine benutzt ihn. */
export function createSupabaseTransport(client: SupabaseClient): SyncTransport {
  return {
    async upsert(table, rows) {
      const { data, error, status } = await client
        .from(table)
        .upsert(rows, { onConflict: 'id' })
        .select('id, updated_at');
      if (error) throw toTransportError(error, status);
      return (data ?? []) as { id: string; updated_at: string }[];
    },

    async fetchChanges(table, { since, after, limit, householdId }) {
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
        .limit(limit);
      if (error) throw toTransportError(error, status);
      return (data ?? []) as SyncRow[];
    },

    async fetchRows(table, ids) {
      if (!ids.length) return [];
      const { data, error, status } = await client.from(table).select('*').in('id', ids);
      if (error) throw toTransportError(error, status);
      return (data ?? []) as SyncRow[];
    },
  };
}
