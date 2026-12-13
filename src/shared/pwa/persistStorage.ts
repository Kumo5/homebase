/**
 * Bittet den Browser, die lokalen HOMEBASE-Daten dauerhaft zu behalten (navigator.storage.persist()).
 * Ohne diese Erlaubnis darf ein Browser bei Speichermangel die lokale Datenbank löschen.
 * - Chrome/Edge/Android entscheiden selbst (installierte Apps bekommen die Erlaubnis meist ohne Nachfrage).
 * - Firefox fragt eventuell einmal nach.
 * - Safari kennt die Funktion teils nicht; dort hilft „Zum Home-Bildschirm“ (siehe IosInstallHint).
 * Gibt zurück, ob der Speicher jetzt dauerhaft ist; Fehler werden still ignoriert (Supabase bleibt die Sicherung).
 */
export async function requestPersistentStorage(storage: Pick<StorageManager, 'persist' | 'persisted'> | undefined =
  typeof navigator === 'undefined' ? undefined : navigator.storage): Promise<boolean> {
  if (!storage?.persist || !storage.persisted) return false;
  try {
    if (await storage.persisted()) return true;
    return await storage.persist();
  } catch {
    return false;
  }
}
