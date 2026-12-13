/**
 * Namen bekannter Artikel (docs/DATENBANK.md, Abschnitt 5).
 * - Anzeigename: wie eingegeben, ohne Leerzeichen am Rand und ohne doppelte Leerzeichen.
 * - Schlüssel (name_key): zusätzlich klein geschrieben. Gleicher Schlüssel = derselbe Artikel (feste ID).
 */

export const ITEM_NAME_MAX = 100;

/** Anzeigename aufräumen: „  Milch   3,5 % “ → „Milch 3,5 %“ */
export function cleanName(name: string): string {
  return name.normalize('NFC').replace(/\s+/g, ' ').trim();
}

/** Schlüssel eines Artikels: „Bio  Milch“ und „bio milch“ ergeben beide „bio milch“. */
export function nameKey(name: string): string {
  return cleanName(name).toLocaleLowerCase('de-DE');
}

/**
 * Umbenennen ist nur eine kleine Korrektur (entschieden 2026-12-13): Groß-/Kleinschreibung und Leerzeichen.
 * „milch“ → „Milch“ geht, „Milch“ → „Hafermilch“ nicht (das wäre ein neuer Artikel).
 */
export function isSmallCorrection(oldName: string, newName: string): boolean {
  const cleaned = cleanName(newName);
  return cleaned.length > 0 && cleaned.length <= ITEM_NAME_MAX && nameKey(oldName) === nameKey(cleaned);
}

/** Für die Suche: zusätzlich ohne Akzente/Umlaute-Punkte und ß → ss („Apfel“ findet „Äpfel“). */
export function searchKey(text: string): string {
  return nameKey(text)
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/ß/g, 'ss');
}
