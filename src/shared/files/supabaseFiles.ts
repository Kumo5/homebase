import type { SupabaseClient } from '@supabase/supabase-js';
import { classifyError } from '@/shared/sync/supabaseTransport';
import { TransportError } from '@/shared/sync/types';
import type { FileTransport } from './types';

/** Privater Bucket aus Migration 0007 (Regeln: nur der eigene Haushalt) */
export const FILES_BUCKET = 'homebase-files';

type StorageLikeError = { message: string; status?: number; statusCode?: string; code?: string; originalError?: unknown };

function statusOf(error: StorageLikeError): number {
  if (typeof error.status === 'number') return error.status;
  const parsed = Number(error.statusCode);
  if (Number.isFinite(parsed)) return parsed;
  // StorageUnknownError: meist „Failed to fetch“ (keine Verbindung)
  return error.originalError instanceof TypeError ? 0 : 500;
}

function toTransportError(error: StorageLikeError): TransportError {
  const status = statusOf(error);
  return new TransportError(classifyError(status, error.code, error.message), error.message, {
    code: error.code,
    status,
    cause: error,
  });
}

function alreadyExists(error: StorageLikeError): boolean {
  return statusOf(error) === 409 || error.code === 'ResourceAlreadyExists' || /already exists|duplicate/i.test(error.message);
}

/** Der echte Weg zum Datei-Speicher: Supabase Storage. Nur shared/files benutzt ihn. */
export function createSupabaseFileTransport(client: SupabaseClient): FileTransport {
  const bucket = () => client.storage.from(FILES_BUCKET);
  return {
    async upload(path, data, type) {
      // Dateien sind unveränderlich (neue ID je Bild) → lange im Browser zwischenspeichern, nie überschreiben
      const { error } = await bucket().upload(path, new Blob([data], { type }), {
        contentType: type,
        cacheControl: '31536000',
        upsert: false,
      });
      if (error && !alreadyExists(error as StorageLikeError)) throw toTransportError(error as StorageLikeError);
    },

    async download(path) {
      const { data, error } = await bucket().download(path);
      if (error || !data) throw toTransportError((error ?? { message: 'leer' }) as StorageLikeError);
      return { data: await data.arrayBuffer(), type: data.type || 'image/webp' };
    },

    async remove(path) {
      const { error } = await bucket().remove([path]);
      if (error) throw toTransportError(error as StorageLikeError);
    },
  };
}

/**
 * Prüft vor dem Löschen einer Datei auf dem Server, ob noch eine Zeile (auch eine gelöschte) auf sie zeigt.
 * Liest nur, was die eigenen Rechte (RLS) erlauben: also nur Zeilen des eigenen Haushalts.
 */
export function createSupabaseReferenceCheck(client: SupabaseClient, tables: readonly string[]) {
  return async (path: string): Promise<boolean> => {
    for (const table of tables) {
      const { data, error, status } = await client.from(table).select('id').eq('image_path', path).limit(1);
      if (error) {
        throw new TransportError(classifyError(status, error.code, error.message), error.message, {
          code: error.code,
          status,
          cause: error,
        });
      }
      if (data && data.length > 0) return true;
    }
    return false;
  };
}
