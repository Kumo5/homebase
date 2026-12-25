/**
 * Was in eine Kachel oder die Karte „Heute“ passt: Sind es mehr als `max`, bleibt die letzte Zeile frei für „… weitere“.
 * `keep` = darf dabei nicht wegfallen.
 */
export function fit<T>(items: readonly T[], max: number, keep: (item: T) => boolean = () => false): { shown: T[]; more: number } {
  if (items.length <= max) return { shown: [...items], more: 0 };
  let free = max - 1 - items.filter(keep).length;
  const shown = items.filter((item) => keep(item) || free-- > 0);
  return { shown, more: items.length - shown.length };
}
