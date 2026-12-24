import type { HomebaseDB } from '@/shared/db/database';
import type { SyncTableConfig } from '@/shared/sync/types';
import { lastImport, RECEIPT } from '@/shared/import/apply';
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
 * Wer in einem Haushalt nur (noch) Gast ist, behält dort nichts aus Tabellen mit `membersOnly` (Finanzen, Wunsch
 * 2026-12-24): Zeilen, Outbox, Stand und verlorene Fassungen im Protokoll verschwinden vom Gerät. Die Rolle ändert nur der Server, sie ist also ein
 * ausdrücklicher Nachweis. Auf dem Server bleibt alles; wird die Person wieder Mitglied, lädt es vollständig neu.
 * Läuft vor und nach jedem Abgleich, auch nach einem gescheiterten: Wartet hier noch eine Änderung, die der Server von
 * einem Gast nicht annimmt, käme es sonst nie zu einem erfolgreichen Lauf.
 */
export async function purgeGuestData(db: HomebaseDB, tables: readonly SyncTableConfig[], userId: string): Promise<void> {
  const restricted = tables.filter((cfg) => cfg.membersOnly);
  if (!restricted.length) return;
  await db.transaction('rw', [...restricted.map((cfg) => db.rows(cfg.name)), db.rows('household_members'), db._outbox, db._sync_state, db._conflicts, db._meta], async () => {
    const active = (await db.rows('household_members').where('user_id').equals(userId).toArray()).filter((m) => !m.deleted_at);
    const writable = new Set(active.filter((m) => m.role !== 'guest').map((m) => String(m.household_id)));
    const guestIn = active.map((m) => String(m.household_id)).filter((hid) => !writable.has(hid));
    if (!guestIn.length) return;
    const names = new Set(restricted.map((cfg) => cfg.name));
    await db._conflicts.filter((c) => names.has(c.table) && guestIn.includes(String(c.lost.household_id))).delete();
    // Der letzte Import merkt sich für „Zurücknehmen“ alte Fassungen
    const receipt = await lastImport(db);
    if (receipt && guestIn.includes(receipt.householdId) && receipt.rows.some((r) => names.has(r.table))) {
      await db._meta.put({ key: RECEIPT, value: { ...receipt, rows: receipt.rows.filter((r) => !names.has(r.table)) } });
    }
    for (const cfg of restricted) {
      for (const hid of guestIn) {
        const ids = (await db.rows(cfg.name).where('household_id').equals(hid).primaryKeys()) as string[];
        await db.rows(cfg.name).bulkDelete(ids);
        await db._outbox.bulkDelete(ids.map((id) => [cfg.name, id] as [string, string]));
        await db._sync_state.delete(`${cfg.name}@${hid}`);
      }
    }
  });
}

/**
 * Nach dem Beitritt zu einem Haushalt (Phase 7b): Haushalt und Mitgliedschaften der anderen sind älter als der
 * gespeicherte Stand und kämen sonst nie an. Also diese beiden Fundament-Tabellen einmal komplett neu laden
 * (wenige Zeilen). Inhalte laden ohnehin vollständig, weil ihr Stand je Haushalt gilt.
 */
export async function resetFoundationCursors(db: HomebaseDB): Promise<void> {
  await db._sync_state.bulkDelete(['households', 'household_members']);
}
