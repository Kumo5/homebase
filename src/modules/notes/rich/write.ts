import type { Node } from '@tiptap/pm/model';
import { photoLine, photoLook } from '../data/photoText';
import { parseNote, type Block, type Parsed } from './parse';

/**
 * Editor → Markdown. Unberührte Teile werden Zeichen für Zeichen aus dem ursprünglichen Text übernommen, nur Geändertes
 * wird neu geschrieben. Neu Geschriebenes wird gleich wieder gelesen und verglichen: Rückstriche (`\*`) kommen nur dazu,
 * wo der Text sonst etwas anderes bedeuten würde.
 */
type Char = { c: string; marks: string[] };
type Line = Char[];

const isBlankLine = (node: Node) => node.type.name === 'paragraph' && !/[^ \t\n]/.test(node.textBetween(0, node.content.size, '', 'x'));
const isList = (node: Node) => /List$/.test(node.type.name);
/** Nach diesen Blöcken darf Text direkt darunter stehen, ohne dazuzugehören */
const endsItself = (node: Node) => ['heading', 'horizontalRule', 'codeBlock'].includes(node.type.name);
/** Beginnt so auch direkt unter einer Textzeile eine Liste (und keine Überschrift, kein Text) */
const startsList = (text: string) => /^(?:[-*+]|1[.)]) +\S/.test(text);
const LINK = 'link:';

function childrenOf(node: Node): Node[] {
  const list: Node[] = [];
  node.forEach((child) => void list.push(...splitBreaks(child)));
  return list;
}

const splitParts = new WeakMap<Node, Node[]>();
/** Umbrüche im Absatz (Umschalt+Eingabe, eingefügter Text) werden zu eigenen Zeilen */
function splitBreaks(node: Node): Node[] {
  if (node.type.name !== 'paragraph') return [node];
  let parts = splitParts.get(node);
  if (!parts) {
    const lines: Node[][] = [[]];
    node.forEach((child) => void (child.type.name === 'hardBreak' ? lines.push([]) : lines.at(-1)!.push(child)));
    parts = lines.length === 1 ? [node] : lines.map((line) => node.type.create(null, line));
    splitParts.set(node, parts);
  }
  return parts;
}

function linkKey(href: unknown, title: unknown): string {
  let address = String(href ?? '');
  try {
    address = encodeURI(decodeURI(address)).replace(/%25/g, '%');
  } catch {
    // kaputte Kodierung: so lassen
  }
  return LINK + JSON.stringify([address, title || null]);
}

/** Eine Zeile Zeichen für Zeichen; Leerzeichen am Rand einer Auszeichnung gehören nicht dazu */
function lineOf(node: Node): Line {
  const line: Line = [];
  node.forEach((child) => {
    if (child.type.name === 'hardBreak') return void line.push({ c: ' ', marks: [] });
    const marks = child.marks.map((m) => (m.type.name === 'link' ? linkKey(m.attrs.href, m.attrs.title) : m.type.name));
    for (const c of child.text ?? '') line.push({ c: c === '\n' ? ' ' : c, marks: [...marks] });
  });
  return tidy(line);
}

function tidy(line: Line): Line {
  if (line.every((x) => /[ \t]/.test(x.c))) return [];
  let from = 0;
  let to = line.length;
  const edge = (i: number) => /[ \t]/.test(line[i]!.c) && !line[i]!.marks.includes('code');
  while (from < to && edge(from)) from++;
  while (to > from && edge(to - 1)) to--;
  const chars = line.slice(from, to).map((x) => ({ c: x.c, marks: x.marks }));
  for (const mark of new Set(chars.flatMap((x) => x.marks))) {
    for (let i = 0; i < chars.length; i++) {
      if (!chars[i]!.marks.includes(mark)) continue;
      let end = i;
      while (end < chars.length && chars[end]!.marks.includes(mark)) end++;
      const drop = (n: number) => (chars[n] = { c: chars[n]!.c, marks: chars[n]!.marks.filter((m) => m !== mark) });
      const text = chars.slice(i, end).map((x) => x.c).join('');
      const href = mark.startsWith(LINK) ? (JSON.parse(mark.slice(LINK.length)) as [string])[0] : null;
      // Eine Adresse, die für sich selbst steht, verlinkt die Leseansicht von allein
      const itself = href !== null && [text, `http://${text}`, `mailto:${text}`].some((x) => linkKey(x, null) === linkKey(href, null));
      if (itself) for (let n = i; n < end; n++) drop(n);
      else if (mark !== 'code') {
        for (let n = i; n < end && /\s/.test(chars[n]!.c); n++) drop(n);
        for (let n = end - 1; n >= i && /\s/.test(chars[n]!.c) && chars[n]!.marks.includes(mark); n--) drop(n);
      }
      i = end;
    }
  }
  return chars;
}

const keyOf = (lines: Line[]) => JSON.stringify(lines.map((line) => line.map((x) => [x.c, [...x.marks].sort().join(' ')])));

type Style = { escape: boolean; italic: '*' | '_'; entity: boolean; noLinks?: boolean; without?: (mark: string) => boolean };
const STYLES: Style[] = [
  { escape: false, italic: '*', entity: false },
  { escape: true, italic: '*', entity: false },
  { escape: true, italic: '_', entity: false },
  // `**Wort:**text` ist für Markdown kein Fettdruck; mit verschlüsseltem Nachbarzeichen schon
  { escape: true, italic: '*', entity: true },
  { escape: true, italic: '_', entity: true },
  // Etwas klebt an einer Adresse, das die Leseansicht mitverlinken würde: dann ohne Link
  { escape: true, italic: '*', entity: false, noLinks: true },
  { escape: true, italic: '_', entity: true, noLinks: true },
  // Kommt praktisch nicht vor: lieber eine Auszeichnung weniger als ein verlorenes Wort
  { escape: true, italic: '*', entity: true, noLinks: true, without: (m) => m === 'code' || m === 'strike' },
  { escape: true, italic: '*', entity: true, noLinks: true, without: (m) => m !== 'bold' },
  { escape: true, italic: '*', entity: false, noLinks: true, without: () => true },
];

function escapeText(text: string, noLinks = false): string {
  if (noLinks) return text.replace(/[\\`*_~[\]<>&@]|:(?=\/\/)|(?<=www)\./gi, '\\$&');
  // Adressen nicht anfassen, sonst stimmen sie nicht mehr
  return text
    .split(/((?:https?:\/\/|www\.)[^\s<>[\]*`]+)/)
    .map((part, i) => (i % 2 ? part : part.replace(/[\\`*_~[\]<>&]/g, '\\$&')))
    .join('');
}

const reduce = (line: Line, style: Style): Line =>
  style.without ? tidy(line.map((x) => ({ c: x.c, marks: x.marks.filter((m) => !style.without!(m)) }))) : line;

function writeLine(source: Line, style: Style): string {
  const line = reduce(source, style);
  const runs: { text: string; marks: string[] }[] = [];
  for (const { c, marks } of line) {
    const last = runs.at(-1);
    if (last && last.marks.length === marks.length && marks.every((m) => last.marks.includes(m))) last.text += c;
    else runs.push({ text: c, marks });
  }
  const token = (mark: string, end = false) =>
    mark === 'bold' ? '**' : mark === 'italic' ? style.italic : mark === 'underline' ? (end ? '</u>' : '<u>') : '~~';
  const reach = (mark: string, from: number) => {
    let n = from;
    while (runs[n]?.marks.includes(mark)) n++;
    return n;
  };
  let out = '';
  const open: string[] = [];
  const close = (mark: string) => {
    if (!mark.startsWith(LINK)) return void (out += token(mark, true));
    const [href, title] = JSON.parse(mark.slice(LINK.length)) as [string, string | null];
    const target = /[\s()<>]/.test(href) || !href ? `<${href.replace(/[<>]/g, encodeURIComponent)}>` : href;
    out += `](${target}${title ? ` "${title.replace(/[\\"]/g, '\\$&')}"` : ''})`;
  };
  runs.forEach((run, i) => {
    const wanted = run.marks.filter((m) => m !== 'code');
    let closed = false;
    while (open.some((m) => !wanted.includes(m))) {
      close(open.pop()!);
      closed = true;
    }
    const fresh = wanted.filter((m) => !open.includes(m)).sort((a, b) => reach(b, i) - reach(a, i) || (a.startsWith(LINK) ? -1 : b.startsWith(LINK) ? 1 : 0));
    for (const mark of fresh) {
      out += mark.startsWith(LINK) ? '[' : token(mark);
      open.push(mark);
    }
    if (run.marks.includes('code')) {
      const longest = Math.max(0, ...(run.text.match(/`+/g) ?? []).map((x) => x.length));
      const fence = '`'.repeat(longest + 1);
      const pad = /^`|`$|^ .*\S.* $/.test(run.text) ? ' ' : '';
      out += fence + pad + run.text + pad + fence;
      return;
    }
    const chars = [...run.text];
    const next = runs[i + 1];
    const encode = (c: string) => `&#${c.codePointAt(0)};`;
    const canEncode = (c: string | undefined) => c !== undefined && !/\s/.test(c);
    let head = '';
    let tail = '';
    if (style.entity && closed && !fresh.length && canEncode(chars[0])) head = encode(chars.shift()!);
    if (style.entity && next?.marks.some((m) => !run.marks.includes(m)) && canEncode(chars.at(-1))) tail = encode(chars.pop()!);
    const text = chars.join('');
    out += head + (style.escape ? escapeText(text, style.noLinks) : text) + tail;
  });
  while (open.length) close(open.pop()!);
  return style.escape ? out.replace(/^(\d+)([.)])/, '$1\\$2').replace(/^[-+#=|:]/, '\\$&').replace(/(\s)(#+)$/, '$1\\$2') : out;
}

/** Nichts darin, was Markdown anders verstehen könnte */
const harmless = (text: string) => !/[\\`*_~[\]<>&@|]|:\/\/|www\.|^[-+#=:]|^\d+[.)]/m.test(text);
const oddBackslash = (text: string) => /\\+$/.exec(text)?.[0].length! % 2 === 1;

/** Liest geschriebenen Text zurück: Ergibt er genau diese Zeilen? */
function reads(text: string, key: string, count: number, prefix: string, toNode: (json: Parsed['doc']) => Node): boolean {
  const parsed = parseNote(prefix + text);
  if (!parsed || (parsed.doc.content?.length ?? 0) !== count) return false;
  const wanted = prefix ? 'heading' : 'paragraph';
  const nodes = childrenOf(toNode(parsed.doc));
  return nodes.every((n) => n.type.name === wanted) && keyOf(nodes.map(lineOf)) === key;
}

/** Spaltenzahl und Ausrichtung einer Tabelle, abgelesen an der ersten Zeile */
const shapeOf = (head: Node) => childrenOf(head).map((cell) => (cell.attrs.align as string | null) ?? '-').join();

export type Writer = (doc: Node) => string;

/** `initial` ist das Dokument, das aus `parsed` entstanden ist, `original` der gespeicherte Text dazu. */
export function createWriter(original: string, parsed: Parsed, initial: Node): Writer {
  type Source = Block & { nodes: Node[]; next: Node[] };
  const sources = new WeakMap<Node, Source>();
  const itemSources = new WeakMap<Node, { raw: string; gap: string; next: Node | null }>();
  const lineSources = new WeakMap<Node, string>();
  /** Tabellenzeilen im Quelltext; `shape` = Spalten und Ausrichtung, zu denen sie passen */
  const rowSources = new WeakMap<Node, { line: string; delimiter: string; shape: string }>();
  const cellTexts = new WeakMap<Node, string>();
  const docs = new WeakMap<Node, string>();
  const groups = new WeakMap<Node, { nodes: Node[]; text: string }>();
  const bodies = new WeakMap<Node, string>();
  const toNode = (json: Parsed['doc']) => initial.type.schema.nodeFromJSON(json);

  const top = childrenOf(initial);
  let at = parsed.leadEmpty;
  parsed.blocks.forEach((block, i) => {
    const nodes = top.slice(at, at + block.size);
    const after = at + block.size;
    const next = i + 1 < parsed.blocks.length ? top.slice(after, after + block.empty + 1) : [];
    sources.set(nodes[0]!, { ...block, nodes, next });
    if (nodes[0]!.type.name === 'paragraph') {
      const lines = block.raw?.split('\n') ?? [];
      if (lines.length === nodes.length) nodes.forEach((n, k) => lineSources.set(n, lines[k]!));
    }
    if (nodes[0]!.type.name === 'table') {
      const rows = childrenOf(nodes[0]!);
      const [head, delimiter, ...rest] = block.raw?.split('\n') ?? [];
      const lines = [head!, ...rest];
      if (lines.length === rows.length) rows.forEach((row, k) => rowSources.set(row, { line: lines[k]!, delimiter: delimiter!, shape: shapeOf(rows[0]!) }));
    }
    if (block.items) {
      const items = childrenOf(nodes[0]!);
      items.forEach((item, k) => itemSources.set(item, { ...block.items![k]!, next: items[k + 1] ?? null }));
    }
    at = after + block.empty;
  });

  const matches = (list: Node[], from: number, part: Node[]) => part.every((n, k) => list[from + k] === n);

  /** Aufeinanderfolgende Textzeilen gehören zusammen: Ein Sternchen oben und eines unten ergäben sonst Kursivschrift */
  function writeText(nodes: Node[], prefix = ''): string {
    const known = groups.get(nodes[0]!);
    if (known && known.nodes.length === nodes.length && matches(nodes, 0, known.nodes)) return known.text;
    const lines = nodes.map(lineOf);
    const simple = lines.every((l) => l.every((x) => !x.marks.length)) && lines.map((l) => l.map((x) => x.c).join('')).join('\n');
    const fits = (text: string, wanted: Line[], start = prefix) =>
      !text.split('\n').some(oddBackslash) && reads(text, keyOf(wanted), wanted.length, start, toNode);
    const firstFit = (part: Line[], start: string) => {
      for (const style of STYLES) {
        const wanted = part.map((l) => reduce(l, style));
        const written = part.map((l) => writeLine(l, style)).join('\n');
        if (fits(written, wanted, start)) return { text: written, wanted };
      }
      return { text: part.map((l) => writeLine(l, STYLES.at(-1)!)).join('\n'), wanted: part };
    };
    let text: string | null = null;
    // „# Titel #“: Die Raute am Ende ginge verloren
    if (typeof simple === 'string' && harmless(simple) && !(prefix && simple.endsWith('#'))) text = simple;
    if (text === null && !prefix) {
      // Zeilen, die niemand geändert hat, wie sie waren; die übrigen einzeln so schlicht wie möglich
      const each = lines.map((line, i) => {
        const raw = lineSources.get(nodes[i]!);
        return raw !== undefined ? { text: raw, wanted: [line] } : firstFit([line], '');
      });
      const joined = each.map((x) => x.text).join('\n');
      if (fits(joined, each.flatMap((x) => x.wanted))) text = joined;
    }
    text ??= firstFit(lines, prefix).text;
    groups.set(nodes[0]!, { nodes, text });
    return text;
  }

  function writeList(list: Node, avoid: string | null): { text: string; mark: string } {
    const items = childrenOf(list);
    const ordered = list.type.name === 'orderedList';
    const known = items.map((item) => itemSources.get(item)).find((x) => x && /^\d/.test(x.raw) === ordered);
    const usual = ordered ? ['.', ')'] : ['-', '*'];
    const old = ordered ? /^\d+([.)])/.exec(known?.raw ?? '')?.[1] : known?.raw[0];
    const mark = old && old !== avoid ? old : usual.find((m) => m !== avoid)!;
    const start = ordered ? Number(list.attrs.start ?? 1) : 0;
    let text = '';
    items.forEach((item, i) => {
      const lead = ordered ? `${start + i}${mark}` : mark;
      const source = itemSources.get(item);
      // Ein Punkt aus einer anderen Listenart hat ein anderes Zeichen davor
      const same = source?.raw.startsWith(lead);
      if (same) text += source!.raw;
      else {
        let body = bodies.get(item);
        if (body === undefined) {
          body = writeBlocks(childrenOf(item), true);
          if (item.type.name === 'listItem' && /^\[[ xX\n]\](?:\s|$)/.test(body)) body = `\\${body}`;
          // „- --“ wäre eine Linie
          if (/^([-*_])(?:[ \t]*\1)*[ \t]*(?:\n|$)/.test(body) && childrenOf(item).find((n) => !isBlankLine(n))?.type.name === 'paragraph') body = `\\${body}`;
          // „[ ] - a“ wäre Text: Was kein Text ist, beginnt darunter
          const first = childrenOf(item).find((n) => !isBlankLine(n));
          if (item.type.name === 'taskItem' && first && first.type.name !== 'paragraph') body = (isList(first) && !startsList(body) ? '\n\n' : '\n') + body;
          bodies.set(item, body);
        }
        const box = item.type.name === 'taskItem' ? `[${item.attrs.checked ? 'x' : ' '}] ` : '';
        const indent = ' '.repeat(lead.length + 1);
        text += `${lead} ${box}${body.replace(/\n(?=[^\n])/g, `\n${indent}`)}`;
      }
      if (i < items.length - 1) text += same && source!.next === items[i + 1] ? source!.gap : '\n';
    });
    return { text, mark };
  }

  /** Inhalt einer Zelle: `|` trennt Spalten und braucht immer einen Rückstrich */
  function writeCell(cell: Node): string {
    let text = cellTexts.get(cell);
    if (text !== undefined) return text;
    const line = lineOf(cell.firstChild!);
    const plainWords = line.map((x) => x.c).join('');
    const write = (style: Style) => writeLine(line, style).replace(/(\\*)\|/g, (all, before: string) => (before.length % 2 ? all : `${before}\\|`));
    const fits = (written: string, style: Style) => {
      const table = parseNote(`| ${written} |\n| --- |`)?.doc;
      const back = table?.content?.length === 1 && table.content[0]!.type === 'table' ? toNode(table).firstChild!.firstChild! : null;
      return back?.childCount === 1 && keyOf([lineOf(back.firstChild!.firstChild!)]) === keyOf([reduce(line, style)]);
    };
    if (line.every((x) => !x.marks.length) && harmless(plainWords)) text = plainWords;
    else text = write(STYLES.find((style) => fits(write(style), style)) ?? STYLES.at(-1)!);
    cellTexts.set(cell, text);
    return text;
  }

  function writeTable(table: Node): string {
    const rows = childrenOf(table);
    const shape = shapeOf(rows[0]!);
    const known = rows.map((row) => rowSources.get(row)).find((x) => x?.shape === shape);
    const join = (cells: string[]) => `| ${cells.join(' | ')} |`;
    const lines = rows.map((row) => {
      const source = rowSources.get(row);
      return source?.shape === shape ? source.line : join(childrenOf(row).map(writeCell));
    });
    const marks: Record<string, string> = { left: ':---', center: ':---:', right: '---:' };
    lines.splice(1, 0, known?.delimiter ?? join(childrenOf(rows[0]!).map((cell) => marks[cell.attrs.align as string] ?? '---')));
    return lines.join('\n');
  }

  function writeBlocks(nodes: Node[], inItem = false): string {
    const isRoot = nodes === rootNodes;
    let out = '';
    let previous: Node | null = null;
    /** Zeichen vor den Punkten der letzten Liste */
    let mark: string | null = null;
    let blank = 0;
    /** ursprünglicher Abstand zum nächsten Block, solange dort noch einer derselben Art steht */
    let gap: string | null = null;
    let i = 0;
    if (isRoot && matches(nodes, 0, top.slice(0, parsed.leadEmpty + 1))) {
      gap = parsed.lead;
      i = parsed.leadEmpty;
    }
    while (i < nodes.length) {
      const node = nodes[i]!;
      if (isBlankLine(node)) {
        blank++;
        i++;
        continue;
      }
      const isText = node.type.name === 'paragraph';
      // Zeilen direkt darunter gehören zum selben Textblock
      let end = i + 1;
      if (isText) while (end < nodes.length && nodes[end]!.type.name === 'paragraph' && !isBlankLine(nodes[end]!)) end++;
      const source = sources.get(node);
      const conflict: string | null = previous?.type === node.type ? mark : null;
      const oldMark = isList(node) && source?.raw ? (/^\d+([.)])/.exec(source.raw)?.[1] ?? source.raw[0]!) : null;
      const raw =
        // „- ---“ wäre selbst eine Linie, deshalb schreibt writeBlock sie in Listen anders
        source && source.raw !== null && !(inItem && node.type.name === 'horizontalRule') && matches(nodes, i, source.nodes) && (!isText || end - i === source.size) && (!oldMark || oldMark !== conflict)
          ? source.raw
          : null;
      let text: string;
      if (raw !== null) {
        text = raw;
        mark = oldMark;
      } else if (isList(node)) ({ text, mark } = writeList(node, conflict));
      else text = writeBlock(node, nodes.slice(i, end), inItem);

      // Direkt unter einer Textzeile muss eindeutig eine Liste anfangen, sonst wird daraus Text oder eine Überschrift
      const afterText: boolean = previous?.type.name === 'paragraph';
      const underText = afterText || previous?.type.name === 'photo';
      const joins = isList(node) && (!underText || startsList(text));
      if (gap !== null && (raw !== null || !previous || (underText ? joins : !isText || endsItself(previous)))) out += raw !== null ? gap : gap.replace(/[ \t]+$/, '');
      else if (!previous) out += isRoot ? '\n'.repeat(blank) : '';
      else {
        const direct: boolean = (isText && afterText) || (!blank && joins && (isList(previous) || inItem));
        out += '\n'.repeat(1 + blank + (direct ? 0 : 1));
      }
      out += text;
      previous = nodes[end - 1]!;
      i = end;
      blank = 0;
      gap = null;
      if (raw === null) continue;
      const { next } = source!;
      if (!next.length) {
        if (isRoot && i === nodes.length) out += source!.gap;
      } else if (matches(nodes, i, next.slice(0, -1)) && nodes[i + next.length - 1]?.type === next.at(-1)!.type) {
        // Leerzeilen dazwischen stecken schon im alten Abstand; gebraucht werden sie nur, falls er nicht passt
        gap = source!.gap;
        blank = next.length - 1;
        i += blank;
        if (isBlankLine(nodes[i]!)) gap = null;
      }
    }
    return out;
  }

  function writeBlock(node: Node, group: Node[], inItem: boolean): string {
    switch (node.type.name) {
      case 'paragraph':
        return writeText(group);
      case 'heading': {
        const prefix = `${'#'.repeat(Number(node.attrs.level))} `;
        return node.textContent.trim() ? prefix + writeText([node], prefix) : prefix.trim();
      }
      case 'codeBlock': {
        const text = node.textContent;
        const longest = Math.max(2, ...(text.match(/`+/g) ?? []).map((x) => x.length));
        const fence = '`'.repeat(longest + 1);
        return `${fence}${node.attrs.language ?? ''}\n${text}${text ? '\n' : ''}${fence}`;
      }
      case 'photo':
        return photoLine(String(node.attrs.path), String(node.attrs.alt));
      case 'table':
        return writeTable(node);
      case 'blockquote':
        return writeBlocks(childrenOf(node))
          .split('\n')
          .map((line) => (line ? `> ${line}` : '>'))
          .join('\n');
      default:
        // „- ---“ wäre selbst eine Linie
        return inItem ? '___' : '---';
    }
  }

  let rootNodes: Node[] = [];
  docs.set(initial, original);
  return (doc) => {
    let text = docs.get(doc);
    if (text === undefined) {
      if (doc.eq(initial)) text = original;
      else {
        rootNodes = childrenOf(doc);
        text = writeBlocks(rootNodes);
      }
      docs.set(doc, text);
    }
    return text;
  };
}

/** Vergleichbare Kurzform eines Dokuments: gleich = die Notiz bedeutet dasselbe */
export function outline(node: Node, withMarks = true): unknown {
  if (node.isTextblock) {
    if (node.type.name === 'codeBlock') return ['code', node.attrs.language ?? null, node.textContent];
    const line = keyOf([withMarks ? lineOf(node) : lineOf(node).map((x) => ({ c: x.c, marks: [] }))]);
    return node.type.name === 'heading' ? ['h', node.attrs.level, line] : line;
  }
  if (node.type.name === 'photo') {
    const { width, side } = photoLook(String(node.attrs.alt));
    return ['photo', node.attrs.path, width, side];
  }
  if (/^table(?:Cell|Header)$/.test(node.type.name)) return [node.type.name, node.attrs.align ?? null, outline(node.firstChild!, withMarks)];
  const children = childrenOf(node);
  // Leerzeilen am Ende, in Listenpunkten und Zitaten auch am Anfang, trägt der Text nicht
  while (children.length > 1 && isBlankLine(children.at(-1)!)) children.pop();
  if (node.type.name !== 'doc') while (children.length > 1 && isBlankLine(children[0]!)) children.shift();
  const inner = children.map((child) => outline(child, withMarks));
  return [node.type.name, node.attrs.start ?? node.attrs.checked ?? null, inner];
}
