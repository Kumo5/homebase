import type { SearchEntry, SearchField } from './types';

/** Suchen ohne Datenbank und Oberfläche: reine Rechnung, mit Tests */

const foldChar = (char: string) => char.toLocaleLowerCase('de-DE').normalize('NFD').replace(/\p{M}/gu, '').replace(/ß/g, 'ss');

/** Klein, ohne Umlautpunkte und Akzente, ß = ss: „Apfel“ findet „Äpfel“ */
export function fold(text: string): string {
  return foldChar(text);
}

/** Einzelne Wörter der Eingabe; ein „#“ davor (Stichwort) zählt nicht */
export function searchWords(query: string): string[] {
  return [...new Set(fold(query).split(/\s+/).map((word) => word.replace(/^#+/, '')).filter(Boolean))];
}

export type Part = { text: string; hit: boolean };

/** Zerlegt einen Text in Treffer und den Rest. Zusammen ergeben die Teile wieder den ganzen Text. */
export function markWords(text: string, words: readonly string[]): Part[] {
  // Gefaltet kann ein Zeichen länger oder kürzer sein: zu jeder Stelle merken, aus welchem Zeichen sie stammt
  const chars = [...text.normalize('NFC')];
  let folded = '';
  const origin: number[] = [];
  chars.forEach((char, i) => {
    const part = foldChar(char);
    folded += part;
    for (let n = 0; n < part.length; n++) origin.push(i);
  });
  const hits = new Set<number>();
  for (const word of words) {
    for (let at = folded.indexOf(word); at >= 0; at = folded.indexOf(word, at + word.length)) {
      for (let n = at; n < at + word.length; n++) hits.add(origin[n]!);
    }
  }
  const parts: Part[] = [];
  chars.forEach((char, i) => {
    const hit = hits.has(i);
    const last = parts.at(-1);
    if (last?.hit === hit) last.text += char;
    else parts.push({ text: char, hit });
  });
  return parts;
}

const BEFORE = 28;
const LENGTH = 110;

/** Kurzer Ausschnitt um das erste gefundene Wort, in einer Zeile. Auch bei sehr langen Notizen schnell: gesucht wird mit indexOf. */
export function excerpt(text: string, words: readonly string[]): string {
  const line = text.normalize('NFC').replace(/\s+/g, ' ').trim();
  const folded = fold(line);
  const found = words.map((word) => folded.indexOf(word)).filter((at) => at >= 0);
  // Gefaltet kann ein Zeichen länger sein, Leerzeichen bleiben aber gleich viele: über das Wort zurück zur Stelle im Text
  const before = folded.slice(0, found.length ? Math.min(...found) : 0).split(' ');
  const inWord = before.pop()!.length;
  const first = line.split(' ', before.length).reduce((sum, word) => sum + word.length + 1, 0) + inWord;
  let start = Math.max(0, first - BEFORE);
  // An einer Wortgrenze beginnen, wenn es davor eine gibt, und nie mitten in einem Emoji
  if (start > 0) {
    const space = line.indexOf(' ', start);
    if (space >= 0 && space < first) start = space + 1;
    else if (/[\uDC00-\uDFFF]/.test(line[start]!)) start++;
  }
  const part = [...line.slice(start, start + LENGTH * 2)].slice(0, LENGTH).join('');
  return `${start > 0 ? '… ' : ''}${part.trim()}${start + part.length < line.length ? ' …' : ''}`;
}

type Indexed = { entry: SearchEntry; title: string; all: string };
export type SearchIndex = readonly Indexed[];

/** Einmal vorbereiten, dann ist jeder getippte Buchstabe schnell */
export function indexEntries(entries: readonly SearchEntry[]): SearchIndex {
  return entries.map((entry) => {
    const title = fold(entry.title);
    return { entry, title, all: [title, ...(entry.fields ?? []).map((field) => fold(field.text))].join('\n') };
  });
}

/**
 * Jedes Wort muss vorkommen, egal in welcher Reihenfolge und ob im Titel oder in einem anderen Feld. Zuerst, was genau so
 * heißt („Milch“ vor „Buttermilch“), dann, was alle Wörter im Titel hat, Erledigtes und Vergangenes zuletzt, sonst die Reihenfolge des Bereichs.
 */
export function findHits(index: SearchIndex, words: readonly string[]): SearchEntry[] {
  if (!words.length) return [];
  const exact = words.join(' ');
  const rank = (item: Indexed) =>
    (item.entry.late ? 3 : 0) + (item.title === exact ? 0 : words.every((word) => item.title.includes(word)) ? 1 : 2);
  return index
    .filter((item) => words.every((word) => item.all.includes(word)))
    .map((item) => ({ item, rank: rank(item) }))
    .sort((a, b) => a.rank - b.rank)
    .map(({ item }) => item.entry);
}

export type Snippet = { label?: string; text: string | null };

/** Steht ein Wort nicht im Titel, soll zu sehen sein, wo es vorkommt. Nur für angezeigte Treffer aufrufen, nicht für alle. */
export function snippetOf(entry: SearchEntry, words: readonly string[]): Snippet | null {
  const title = fold(entry.title);
  const missing = words.filter((word) => !title.includes(word));
  if (!missing.length) return null;
  let best: { field: SearchField; count: number } | null = null;
  for (const field of entry.fields ?? []) {
    if (field.shown) continue;
    const text = fold(field.text);
    const count = missing.filter((word) => text.includes(word)).length;
    if (count > (best?.count ?? 0)) best = { field, count };
  }
  if (!best) return null;
  return { label: best.field.label, text: best.field.secret?.() ? null : excerpt(best.field.text, missing) };
}
