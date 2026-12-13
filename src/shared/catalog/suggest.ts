import { searchKey } from './names';
import type { ItemRow } from './tables';

type Suggestible = Pick<ItemRow, 'id' | 'name' | 'is_favorite' | 'use_count' | 'last_used_at' | 'deleted_at'>;

/** Häufig und zuletzt benutzte Artikel zuerst, Favoriten ganz vorn. */
function byUsage(a: Suggestible, b: Suggestible): number {
  return (
    Number(b.is_favorite) - Number(a.is_favorite) ||
    b.use_count - a.use_count ||
    (b.last_used_at ?? '').localeCompare(a.last_used_at ?? '') ||
    a.name.localeCompare(b.name, 'de')
  );
}

/**
 * Vorschläge beim Tippen aus den bekannten Artikeln (gelöschte nicht).
 * Reihenfolge: Name beginnt mit der Eingabe → ein Wort beginnt damit → kommt irgendwo vor;
 * innerhalb davon Favoriten, dann Häufigkeit. Groß/klein und Umlaut-Punkte sind egal („apfel“ findet „Äpfel“).
 */
export function suggestItems<T extends Suggestible>(items: readonly T[], query: string, limit = 6): T[] {
  const q = searchKey(query);
  if (!q) return [];
  const ranked: { item: T; rank: number }[] = [];
  for (const item of items) {
    if (item.deleted_at) continue;
    const key = searchKey(item.name);
    const rank = key.startsWith(q) ? 0 : key.split(' ').some((w) => w.startsWith(q)) ? 1 : key.includes(q) ? 2 : -1;
    if (rank >= 0) ranked.push({ item, rank });
  }
  return ranked
    .sort((a, b) => a.rank - b.rank || byUsage(a.item, b.item))
    .slice(0, limit)
    .map((r) => r.item);
}

/** Favoriten für die Schnellauswahl (ohne Eingabe) */
export function favoriteItems<T extends Suggestible>(items: readonly T[], limit = 12): T[] {
  return items.filter((i) => i.is_favorite && !i.deleted_at).sort(byUsage).slice(0, limit);
}
