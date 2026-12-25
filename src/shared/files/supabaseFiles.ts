import type { SupabaseClient } from '@supabase/supabase-js';
import { classifyError } from '@/shared/sync/supabaseTransport';
import { TransportError } from '@/shared/sync/types';
import type { TextColumns } from './fileSync';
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

/** Belegter Platz in Byte: alle Bilder, die dieses Konto sehen darf */
export async function storageUsage(client: SupabaseClient, householdIds: readonly string[], userId: string): Promise<number> {
  const folders = householdIds.flatMap((id) => ['einkauf', 'vorrat', 'rezepte', 'notizen', `privat/${userId}`].map((folder) => `${id}/${folder}`));
  const PAGE = 1000;
  const sizeOf = async (folder: string) => {
    let sum = 0;
    for (let offset = 0; ; offset += PAGE) {
      const { data, error } = await client.storage.from(FILES_BUCKET).list(folder, { limit: PAGE, offset });
      if (error) throw toTransportError(error as StorageLikeError);
      for (const file of data) sum += Number(file.metadata?.size ?? 0);
      if (data.length < PAGE) return sum;
    }
  };
  return (await Promise.all(folders.map(sizeOf))).reduce((a, b) => a + b, 0);
}

/**
 * Prüft vor dem Löschen einer Datei auf dem Server, ob noch eine Zeile (auch eine gelöschte) auf sie zeigt.
 * Liest nur, was die eigenen Rechte (RLS) erlauben: also nur Zeilen des eigenen Haushalts.
 */
export function createSupabaseReferenceCheck(client: SupabaseClient, tables: readonly string[], texts: TextColumns = {}) {
  return async (path: string): Promise<boolean> => {
    const checks = [
      ...tables.map((table) => () => client.from(table).select('id').eq('image_path', path).limit(1)),
      // im Text gesucht, gelöschte Zeilen zählen nicht (fileSync.ts)
      ...Object.entries(texts).map(
        ([table, column]) => () => client.from(table).select('id').is('deleted_at', null).like(column, `%${path}%`).limit(1),
      ),
    ];
    for (const check of checks) {
      const { data, error, status } = await check();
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
