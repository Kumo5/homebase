import { nameKey, searchKey } from '@/shared/catalog/names';
import type { ItemRow } from '@/shared/catalog/tables';

/** Wortstamm ohne Mehrzahl und Umlaute: „Zwiebeln“ → „zwiebel“, „Äpfel“ → „apfel“, „Eier“ → „ei“ */
function stem(name: string): string {
  const key = searchKey(name).replace(/[^\p{L}\p{N} ]/gu, '');
  const cut = key.replace(/(?:en|er|e|n|(?<=\p{L}{3})s)$/u, '');
  return cut.length >= 2 ? cut.replace(/e$/, '') : key;
}

/** Höchstens ein Buchstabe anders, zu viel oder zu wenig („Spagetti“) */
function oneTypo(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1 || Math.min(a.length, b.length) < 6) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  let x = a.length;
  let y = b.length;
  while (x > i && y > i && a[x - 1] === b[y - 1]) {
    x--;
    y--;
  }
  return x - i <= 1 && y - i <= 1;
}

export type NameMatch = { kind: 'known'; item: ItemRow } | { kind: 'similar'; item: ItemRow } | { kind: 'new' };

/** Gleich geschrieben passt von selbst. Ähnliches wird gefragt, nie still zusammengeführt. */
export function matchName(name: string, items: readonly ItemRow[]): NameMatch {
  const key = nameKey(name);
  const active = items.filter((i) => !i.deleted_at && !i.merged_into);
  const known = active.find((i) => i.name_key === key);
  if (known) return { kind: 'known', item: known };
  const own = stem(name);
  const plain = searchKey(name);
  const close = active
    .filter((i) => stem(i.name) === own || oneTypo(searchKey(i.name), plain))
    .sort((a, b) => Number(stem(b.name) === own) - Number(stem(a.name) === own) || b.use_count - a.use_count || a.name.localeCompare(b.name, 'de'));
  return close[0] ? { kind: 'similar', item: close[0] } : { kind: 'new' };
}
