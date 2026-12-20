import type { HomebaseDB } from '@/shared/db/database';
import type { SyncTableConfig } from '@/shared/sync/types';
import { activeHouseholdIds } from './households';
import { personalHouseholdId } from './ids';

/**
 * Räumt das Gerät auf, wenn das Konto einen Haushalt verloren hat (gelöscht, entfernt, ausgetreten):
 * Alle Zeilen dieses Haushalts, ihre Outbox-Einträge, der Sync-Stand und die lokalen Bilder verschwinden.
 *
 * Nur bei **ausdrücklichem Nachweis**: Die eigene Mitgliedschaft liegt lokal als beendet vor (deleted_at)
 * und es gibt keine aktive eigene Mitgliedschaft im selben Haushalt. Fehlt eine Mitgliedschaft nur (z. B. weil
 * ihr Download abgebrochen ist), wird NICHTS gelöscht. Der persönliche Haushalt wird nie aufgeräumt.
 * Die eigene beendete Mitgliedschaft bleibt als Merkzeichen liegen. Danach werden die Stände von households und
 * household_members zurückgesetzt, damit ein erneuter Beitritt alles wieder vollständig lädt.
 * Läuft als letzter Schritt eines erfolgreichen Sync-Laufs (docs/SYNC.md, Abschnitt 4e).
 * Rückgabe: die aufgeräumten Haushalts-IDs.
 */
export async function purgeLostHouseholds(
  db: HomebaseDB,
  tables: readonly SyncTableConfig[],
  userId: string,
): Promise<string[]> {
  const own = await db.rows('household_members').where('user_id').equals(userId).toArray();
  const keep = new Set(await activeHouseholdIds(db, userId));
  keep.add(personalHouseholdId(userId));
  const lost = new Set(own.filter((m) => m.deleted_at).map((m) => String(m.household_id)).filter((hid) => !keep.has(hid)));
  if (!lost.size) return [];

  const householdOf = (table: string, row: Record<string, unknown>): string | null => {
    if (table === 'households') return String(row.id);
    if (table === 'profiles') return null;
    return row.household_id == null ? null : String(row.household_id);
  };

  const doomed: { table: string; ids: string[] }[] = [];
  for (const cfg of tables) {
    if (cfg.name === 'profiles') continue;
    const ids: string[] = [];
    await db.rows(cfg.name).each((row) => {
      const hid = householdOf(cfg.name, row);
      if (!hid || !lost.has(hid)) return;
      if (cfg.name === 'household_members' && row.user_id === userId) return;
      ids.push(row.id);
    });
    if (ids.length) doomed.push({ table: cfg.name, ids });
  }

  const lostIds = [...lost];
  const stateKeys = (await db._sync_state.toArray())
    .map((s) => s.table)
    .filter((key) => lostIds.some((hid) => key.endsWith(`@${hid}`)));
  const filePaths = (await db._files.toArray()).map((f) => f.path).filter((p) => lost.has(p.split('/')[0] ?? ''));
  const deletePaths = (await db._file_deletes.toArray())
    .map((f) => f.path)
    .filter((p) => lost.has(p.split('/')[0] ?? ''));
  if (!doomed.length && !stateKeys.length && !filePaths.length && !deletePaths.length) return [];

  await db.transaction(
    'rw',
    [...doomed.map((d) => db.rows(d.table)), db._outbox, db._sync_state, db._files, db._file_deletes],
    async () => {
      for (const { table, ids } of doomed) {
        await db.rows(table).bulkDelete(ids);
        await db._outbox.bulkDelete(ids.map((id) => [table, id] as [string, string]));
      }
      // Erneuter Beitritt (7b) oder Wiederherstellen: Haushalt und Mitglieder sind älter als der Stand → neu laden
      await db._sync_state.bulkDelete([...stateKeys, 'households', 'household_members']);
      await db._files.bulkDelete(filePaths);
      await db._file_deletes.bulkDelete(deletePaths);
    },
  );
  return lostIds;
}

/**
 * Nach dem Beitritt zu einem Haushalt (Phase 7b): Haushalt und Mitgliedschaften der anderen sind älter als der
 * gespeicherte Stand und kämen sonst nie an. Also diese beiden Fundament-Tabellen einmal komplett neu laden
 * (wenige Zeilen). Inhalte laden ohnehin vollständig, weil ihr Stand je Haushalt gilt.
 */
export async function resetFoundationCursors(db: HomebaseDB): Promise<void> {
  await db._sync_state.bulkDelete(['households', 'household_members']);
}
