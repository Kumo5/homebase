/**
 * Reihenfolge per Drag & Drop (Phase 3b): Eine Liste zeigt immer nur einen Teil der Artikel bzw. Kategorien.
 * Verschiebt man dort etwas, sollen die gezeigten in der neuen Reihenfolge stehen und alle anderen ihren
 * Platz behalten. Dafür bekommen die gezeigten genau die Plätze, die sie vorher zusammen belegt hatten.
 *
 * Beispiel: alle = [A, x, B, y, C], gezeigt neu = [C, A, B] → [C, x, A, y, B]
 * Gezeigte, die in „alle“ fehlen, kommen ans Ende.
 */
export function reorderWithSlots(all: readonly string[], shownNewOrder: readonly string[]): string[] {
  const shown = new Set(shownNewOrder);
  const result = [...all];
  const slots: number[] = [];
  all.forEach((id, index) => {
    if (shown.has(id)) slots.push(index);
  });
  const queue = shownNewOrder.filter((id) => all.includes(id));
  slots.forEach((slot, i) => {
    result[slot] = queue[i]!;
  });
  for (const id of shownNewOrder) if (!all.includes(id)) result.push(id);
  return result;
}

/** Abstand der Platznummern: lässt Luft, falls später einzelne Plätze dazwischen nötig sind */
export const SORT_STEP = 10;

/** Sortierung nach Platz: zuerst die mit Platznummer, ohne Nummer danach, gleiche Plätze nach Namen */
export function byPlaceThenName(
  a: { sort_order?: number | null; name: string },
  b: { sort_order?: number | null; name: string },
): number {
  const pa = a.sort_order ?? Number.POSITIVE_INFINITY;
  const pb = b.sort_order ?? Number.POSITIVE_INFINITY;
  if (pa !== pb) return pa < pb ? -1 : 1;
  return a.name.localeCompare(b.name, 'de');
}
