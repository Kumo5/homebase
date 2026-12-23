import { t } from '@/shared/i18n';

export type DayPart = 'morning' | 'day' | 'evening' | 'night';

export function dayPart(date: Date): DayPart {
  const hour = date.getHours();
  if (hour < 5 || hour >= 22) return 'night';
  if (hour < 11) return 'morning';
  return hour < 17 ? 'day' : 'evening';
}

/** Gemischte Reihenfolge für eine Runde; gleiche Runde = gleiche Reihenfolge */
function shuffled(count: number, seed: number): number[] {
  const order = Array.from({ length: count }, (_, i) => i);
  let s = (seed * 2654435761 + 12345) >>> 0;
  for (let i = count - 1; i > 0; i--) {
    s = (s * 1103515245 + 12345) % 2147483648;
    const other = Math.floor((s / 2147483648) * (i + 1));
    [order[i], order[other]] = [order[other]!, order[i]!];
  }
  return order;
}

/**
 * Spruch für heute und diese Tageszeit. Er ergibt sich aus dem Datum: Beim Neuladen und auf anderen Geräten bleibt er
 * gleich, und bevor sich einer wiederholt, waren alle anderen dran.
 */
export function greeting(now: Date, name: string | null): string {
  const part = dayPart(now);
  const texts = t(`greeting.${part}`).split('|');
  // Nach Mitternacht ist es noch dieselbe Nacht
  const day = Math.floor(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 86_400_000) - (now.getHours() < 5 ? 1 : 0);
  const round = Math.floor(day / texts.length);
  const seed = round * 4 + ['morning', 'day', 'evening', 'night'].indexOf(part);
  const order = shuffled(texts.length, seed);
  // Der letzte der vorigen Runde darf nicht gleich wieder vorn stehen (der letzte dieser Runde bleibt, wo er ist)
  if (order[0] === shuffled(texts.length, seed - 4).at(-1)) [order[0], order[1]] = [order[1]!, order[0]!];
  const text = texts[order[day % texts.length]!]!;
  if (!name) return text;
  // „Noch wach?“ → „Noch wach, Alex?“
  const [, words, end] = /^(.*?)([?!]?)$/.exec(text)!;
  return `${words}, ${name}${end}`;
}
