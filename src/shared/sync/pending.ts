import { useLiveQuery } from 'dexie-react-hooks';
import type { HomebaseDB } from '@/shared/db/database';

/** Wartende Änderungen: Datenzeilen in der Outbox und Bilder, die noch hochgeladen werden müssen */
export function usePendingCounts(db: HomebaseDB): { rows: number; files: number; total: number } {
  const rows = useLiveQuery(() => db._outbox.count(), [db], 0);
  const files = useLiveQuery(() => db._files.where('upload').equals(1).count(), [db], 0);
  return { rows, files, total: rows + files };
}
