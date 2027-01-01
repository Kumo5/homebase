import { isPhotoLine } from './photoText';

/** Kleine Helfer für den Markdown-Text der Notizen (ohne Bibliothek, damit sie auch die Übersicht nutzen kann). */

const ITEM = /^(\s*(?:>\s*)*)([-*+]|\d+[.)])(\s+)(?:\[([ xX])\](\s+|$))?/;

/** Anfang der Zeile, in der `at` liegt (lastIndexOf sucht mit -1 trotzdem an Stelle 0) */
const lineStart = (text: string, at: number) => (at > 0 ? text.lastIndexOf('\n', at - 1) + 1 : 0);

/** Anfänge und Enden von allem, was sich ineinander schachteln lässt */
const NESTING = /[[\]]|<\/?u>|\*+|_+|~+/g;
const DEEPEST = 400;
/** So viel in einem Stück (ohne Leerzeile) liest die App noch flüssig */
const LINES_MAX = 5_000;
const MARKS_MAX = 8_000;
/** Zellen aller Tabellen zusammen; kurze Zeilen füllt Markdown auf die volle Breite auf */
const CELLS_MAX = 20_000;
/** Leer, Satzzeichen, alles andere (auch halbe Emojis): Fettdruck beginnt vor dem schwereren Zeichen und endet nach ihm */
const weight = (char = ' ') => (/\s/.test(char) ? 0 : /[\p{P}\p{S}]/u.test(char) ? 1 : 2);

/**
 * Hunderte Ebenen ineinander, Tabellen mit Zehntausenden Zellen und Ähnliches schreibt niemand von Hand; sie brächten die App zum
 * Stillstand. Solche Notizen werden als einfacher Text gezeigt.
 */
export function isTooComplex(text: string): boolean {
  // Zeilenanfang aus Einrückung, Zitat- und Listenzeichen: Auch über viele Zeilen verteilt wird er mit jeder Ebene länger
  if (/^(?:[ \t>]|\[\^[^\]\n]*\]:|(?:[-+*]|\d{1,9}[.)])(?=[ \t])){200}/m.test(text)) return true;
  let cells = 0;
  for (const part of text.replace(/\r\n?/g, '\n').split(/\n[ \t]*(?=\n)/)) {
    const lines = part.split('\n');
    if (lines.length > LINES_MAX) return true;
    let columns = 0;
    for (const line of lines) {
      if (/^[\s>|:-]*$/.test(line) && line.includes('|') && line.includes('-')) columns = Math.max(columns, line.split('|').length);
      cells += columns;
    }
    if (cells > CELLS_MAX) return true;

    // Je Art getrennt: Ein _ beendet kein *. Tief ist nur, was auch wieder zugeht, nicht 500-mal „~5 €“
    const open: Record<string, number> = {};
    const most: Record<string, number> = {};
    let marks = 0;
    for (const { 0: mark, index } of part.matchAll(NESTING)) {
      if (++marks > MARKS_MAX) return true;
      const kind = mark === ']' ? '[' : mark[0]!;
      let step = mark === '[' || mark === '<u>' ? 1 : -1;
      if (/[*_~]/.test(kind)) step = mark.length * Math.sign(weight(part[index + mark.length]) - weight(part[index - 1]));
      open[kind] = Math.max(0, (open[kind] ?? 0) + step);
      most[kind] = Math.max(most[kind] ?? 0, open[kind]);
      if (most[kind] - open[kind] > DEEPEST) return true;
    }
  }
  return false;
}

type HtmlNode = { type: string; value?: string; tagName?: string; properties?: object; children?: HtmlNode[]; position?: { start: unknown; end: unknown } };

/**
 * Unterstrichen (`<u>Wort</u>`) kennt Markdown nicht. Nur dieses eine Paar wird erkannt, alles andere HTML bleibt Text.
 * Für die Leseansicht und den Editor, damit beide dasselbe zeigen.
 */
export function rehypeUnderline() {
  const walk = (node: HtmlNode) => {
    const list = node.children ?? [];
    for (let end = 0; end < list.length; end++) {
      if (list[end]!.type !== 'raw' || list[end]!.value !== '</u>') continue;
      const start = list.slice(0, end).findLastIndex((n) => n.type === 'raw' && n.value === '<u>');
      if (start < 0) continue;
      const [from, to] = [list[start]!.position, list[end]!.position];
      const inner = list.slice(start + 1, end);
      const u: HtmlNode = { type: 'element', tagName: 'u', properties: {}, children: inner, position: from && to && { start: from.start, end: to.end } };
      list.splice(start, end - start + 1, u);
      end = start;
    }
    list.forEach(walk);
  };
  return (tree: unknown) => walk(tree as HtmlNode);
}

/** Aus „[Text](Adresse)“ und „![Text](Adresse)“ wird „Text“. Ohne regulären Ausdruck, damit auch sehr lange Zeilen schnell gehen */
function linkText(line: string): string {
  let out = '';
  let at = 0;
  for (;;) {
    const open = line.indexOf('[', at);
    const close = open < 0 ? -1 : line.indexOf(']', open);
    if (close < 0) return out + line.slice(at);
    if (line[close + 1] !== '(') {
      out += line.slice(at, close + 1);
      at = close + 1;
      continue;
    }
    const end = line.indexOf(')', close + 2);
    if (end < 0) return out + line.slice(at);
    out += line.slice(at, open > at && line[open - 1] === '!' ? open - 1 : open) + line.slice(open + 1, close);
    at = end + 1;
  }
}

/** Lesbarer Text ohne Markdown-Zeichen und Fotos, für Übersicht, Suche und Titel */
export function plainText(body: string, unescape = true): string {
  const cells = (line: string) => line.split('|').map((x) => x.trim()).filter(Boolean).join(', ');
  return body
    .split('\n')
    .filter((line) => !isPhotoLine(line) && !/^\s*(?:```|~~~)/.test(line) && !/^\s*(?:[-*_]\s*){3,}$/.test(line) && !/^\s*(?:\|\s*)?:?---[-|:\s]*$/.test(line))
    .map((line) =>
      linkText(
        line
          .replace(/\\([!-/:-@[-`{-~])/g, (all, c: string) => (!unescape ? all : `\uE000${c.charCodeAt(0)};`))
          .replace(/^\s*(?:>\s*)*(?:#{1,6}\s+)?/, '')
          .replace(/^(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s*)?/, ''),
      )
        .replace(/(\*\*|__|~~|`)/g, '')
        .replace(/<\/?u>/g, (all) => (unescape ? '' : all))
        .replace(/^\s*\|.*\|\s*$/, (all) => (unescape ? cells(all) : all))
        .replace(/(^|\W)[*_](\S[^*_]*)[*_](?=\W|$)/g, '$1$2')
        // Mit Rückstrich geschützte Zeichen und verschlüsselte Buchstaben, wie sie der Editor schreibt
        .replace(/\uE000(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)))
        .replace(/&#(\d{1,6});/g, (_, code: string) => String.fromCodePoint(Number(code)))
        .trim(),
    )
    .join('\n')
    .replace(/\n{2,}/g, '\n')
    .trim();
}

/**
 * Beim Lesen steht ein Titel, der aus der ersten Zeile stammt, schon darüber: Die Zeile wird mit Leerzeichen überdeckt
 * (gleich lang, damit die Stellen der Häkchen stimmen).
 */
export function withoutTitleLine(title: string, body: string): string {
  const line = body.split('\n').find((l) => /\S/.test(l));
  if (!line || ITEM.test(line) || /^\s*[`~|>]/.test(line) || (plainText(line) !== title && plainText(line, false) !== title)) return body;
  // Ein Link muss zum Antippen stehen bleiben
  if (/\]\(|https?:\/\/|www\./i.test(line)) return body;
  // Die Zeile darunter macht sie zur Überschrift oder zum Tabellenkopf: dann lieber doppelt als kaputt
  const next = body.slice(body.indexOf(line) + line.length + 1).split('\n')[0]!;
  if (/^[\s|:=-]*$/.test(next) && /[=-]/.test(next)) return body;
  return body.replace(line, () => ' '.repeat(line.length));
}

/**
 * Häkchen im Text setzen oder wegnehmen. `offset` ist die Stelle des Listenpunkts im angezeigten Text `shown`.
 * Hat sich der Text inzwischen geändert (`current`), wird dieselbe Zeile dort gesucht. null = es gibt sie nicht mehr.
 */
export function setCheck(current: string, shown: string, offset: number, checked: boolean): string | null {
  const start = lineStart(shown, offset);
  const end = shown.indexOf('\n', offset);
  const line = shown.slice(start, end < 0 ? undefined : end);
  if (ITEM.exec(line)?.[4] === undefined) return null;
  const key = (l: string) => l.replace(ITEM, (_, indent: string, mark: string) => `${indent}${mark} [] `);
  const lines = current.split('\n');
  const before = shown.slice(0, start).split('\n').slice(0, -1);
  let index = before.length;
  if (current !== shown) {
    // die wievielte gleiche Zeile war es?
    let nth = before.filter((l) => key(l) === key(line)).length;
    index = lines.findIndex((l) => key(l) === key(line) && nth-- === 0);
  }
  const target = lines[index];
  if (target === undefined || ITEM.exec(target)?.[4] === undefined) return null;
  lines[index] = target.replace(/\[[ xX]\]/, checked ? '[x]' : '[ ]');
  return lines.join('\n');
}

export type Edit = { text: string; start: number; end: number };
export type Format = 'heading' | 'bold' | 'underline' | 'list' | 'check';

/** Knöpfe über dem Textfeld. Ein zweiter Tipp nimmt die Gestaltung wieder weg. */
export function applyFormat({ text, start, end }: Edit, format: Format): Edit {
  if (format === 'bold' || format === 'underline') {
    const [open, close] = format === 'bold' ? ['**', '**'] : ['<u>', '</u>'];
    const [before, after] = [open.length, close.length];
    const chosen = text.slice(start, end);
    if (text.slice(Math.max(0, start - before), start) === open && text.slice(end, end + after) === close) {
      return { text: text.slice(0, start - before) + chosen + text.slice(end + after), start: start - before, end: end - before };
    }
    // Leerzeichen am Rand gehören nicht zwischen die Sternchen, sonst bleibt es kein Fettdruck
    const from = start + (chosen.length - chosen.trimStart().length);
    const to = Math.max(from, start + chosen.trimEnd().length);
    return { text: text.slice(0, from) + open + text.slice(from, to) + close + text.slice(to), start: from + before, end: to + before };
  }
  const first = lineStart(text, start);
  const stop = end > start && text[end - 1] === '\n' ? end - 1 : end;
  const next = text.indexOf('\n', stop);
  const last = next < 0 ? text.length : next;
  const lines = text.slice(first, last).split('\n');
  const used = lines.filter((l) => l.trim());
  const isOn = (line: string) => {
    if (format === 'heading') return /^#{1,6}\s/.test(line);
    const item = ITEM.exec(line);
    return Boolean(item) && (format === 'check') === (item![4] !== undefined);
  };
  const off = used.length > 0 && used.every(isOn);
  const marker = format === 'heading' ? '## ' : format === 'list' ? '- ' : '- [ ] ';
  const changed = lines.map((line) => {
    if (!line.trim() && lines.length > 1) return line;
    const indent = /^\s*/.exec(line)![0];
    const bare = line.slice(indent.length).replace(/^#{1,6}\s+/, '').replace(ITEM, '');
    return off ? indent + bare : `${format === 'heading' ? '' : indent}${marker}${bare}`;
  });
  const block = changed.join('\n');
  const result = text.slice(0, first) + block + text.slice(last);
  if (start === end) {
    const caret = Math.max(first, start + block.length - (last - first));
    return { text: result, start: caret, end: caret };
  }
  return { text: result, start: first, end: first + block.length };
}

/**
 * Nach der Eingabetaste in einer Liste geht die Liste weiter; in einem leeren Punkt hört sie auf.
 * `text` enthält den Umbruch schon, `caret` steht direkt dahinter. null = nichts zu tun.
 */
export function continueList(text: string, caret: number): Edit | null {
  if (text[caret - 1] !== '\n') return null;
  const begin = lineStart(text, caret - 1);
  const line = text.slice(begin, caret - 1);
  const item = ITEM.exec(line);
  if (!item) return null;
  if (line.length === item[0].length) {
    // Die Leerzeile bleibt stehen: Ohne sie gehörte der nächste Satz für Markdown noch zum letzten Punkt
    return { text: `${text.slice(0, begin)}\n${text.slice(caret)}`, start: begin + 1, end: begin + 1 };
  }
  const number = /^(\d+)(.)$/.exec(item[2]!);
  const mark = number ? `${Number(number[1]) + 1}${number[2]}` : item[2]!;
  const prefix = `${item[1]}${mark} ${item[4] === undefined ? '' : '[ ] '}`;
  return { text: text.slice(0, caret) + prefix + text.slice(caret), start: caret + prefix.length, end: caret + prefix.length };
}

/**
 * Steht ein Link allein in einer Zeile, bekommt er eine eigene Fläche (LinkCard). Nur in gewöhnlichen Absätzen: In Listen, Zitaten
 * und Tabellen bleibt er ein Link im Text.
 */
export function rehypeLinkCards() {
  const isSpace = (node: HtmlNode) => node.type === 'text' && !node.value?.trim();
  const cardOf = (line: HtmlNode[]): HtmlNode | null => {
    const [only, ...more] = line.filter((node) => !isSpace(node));
    const href = only?.tagName === 'a' && !more.length ? (only.properties as { href?: unknown } | undefined)?.href : null;
    // Ein Foto als Link hätte keinen Text
    if (typeof href !== 'string' || !/^https?:\/\//i.test(href) || !hasText(only!)) return null;
    return { ...only!, properties: { ...only!.properties, dataCard: 'true' } };
  };
  const hasText = (node: HtmlNode): boolean => (node.type === 'text' ? Boolean(node.value?.trim()) : (node.children ?? []).some(hasText));
  return (tree: HtmlNode) => {
    tree.children = tree.children?.flatMap((block) => {
      if (block.tagName !== 'p') return [block];
      const lines: HtmlNode[][] = [[]];
      for (const node of block.children ?? []) {
        if (node.tagName === 'br') lines.push([]);
        else lines.at(-1)!.push(node);
      }
      if (!lines.some(cardOf)) return [block];
      const result: HtmlNode[] = [];
      let text: HtmlNode[] = [];
      const close = () => {
        if (text.some((node) => node.tagName !== 'br' && !isSpace(node))) result.push({ ...block, children: text });
        text = [];
      };
      for (const line of lines) {
        const card = cardOf(line);
        if (card) {
          close();
          result.push(card);
        } else text.push(...(text.length ? [{ type: 'element', tagName: 'br', properties: {}, children: [] }] : []), ...line);
      }
      close();
      return result;
    });
  };
}
