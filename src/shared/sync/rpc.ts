import { getSupabase } from '@/shared/supabase/client';
import { classifyError } from './supabaseTransport';
import { TransportError } from './types';

/**
 * Ruft eine geprüfte Datenbank-Funktion auf (Schema homebase, z. B. create_household). Nur online.
 * Für alles, was Rechte verändert (Haushalte, später Einladungen und Rollen): Die Funktion prüft selbst,
 * wer was darf. Fehler kommen als TransportError; `code` ist dann der kurze Schlüssel aus der Funktion
 * (z. B. 'not_owner'), sonst der Postgres-/PostgREST-Code.
 */
export async function callRpc<T = unknown>(name: string, args: Record<string, unknown>): Promise<T> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new TransportError('offline', 'offline', { status: 0 });
  }
  let response;
  try {
    response = await getSupabase().rpc(name, args);
  } catch (error) {
    throw new TransportError('offline', error instanceof Error ? error.message : String(error), { cause: error });
  }
  const { data, error, status } = response;
  if (error) {
    const key = /^[a-z_]+$/.test(error.message) ? error.message : error.code;
    throw new TransportError(classifyError(status, error.code, error.message), error.message, {
      code: key,
      status,
      cause: error,
    });
  }
  return data as T;
}

/**
 * Liest Zeilen direkt vom Server (nur online), für Daten, die bewusst NICHT auf dem Gerät liegen
 * (z. B. offene Einladungen, Phase 7b: nur Eigentümer sehen sie, die Rechte prüft die Datenbank).
 */
export async function selectOnline<T = Record<string, unknown>>(
  table: string,
  columns: string,
  filter: { column: string; value: string },
): Promise<T[]> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new TransportError('offline', 'offline', { status: 0 });
  }
  let response;
  try {
    response = await getSupabase().from(table).select(columns).eq(filter.column, filter.value);
  } catch (error) {
    throw new TransportError('offline', error instanceof Error ? error.message : String(error), { cause: error });
  }
  const { data, error, status } = response;
  if (error) {
    throw new TransportError(classifyError(status, error.code, error.message), error.message, {
      code: error.code,
      status,
      cause: error,
    });
  }
  return (data ?? []) as T[];
}
