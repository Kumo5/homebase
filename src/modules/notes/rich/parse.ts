import type { JSONContent } from '@tiptap/react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { isTooComplex, rehypeUnderline } from '../data/markdown';
import { isPlainAlt, photoFromAddress } from '../data/photoText';

/**
 * Markdown → Editor. Gelesen wird mit demselben Baustein wie in der Leseansicht, damit beide dasselbe zeigen.
 *
 * Im Editor ist jede Zeile ein Absatz und jede Leerzeile ein leerer Absatz, wie in einem Textfeld. Dazu merkt sich das
 * Ergebnis, aus welchem Stück Quelltext jeder Teil stammt: Was man nicht anfasst, wird später genau so zurückgeschrieben.
 */
export type Block = {
  /** so viele Teile des Dokuments gehören dazu (ein Textblock kann mehrere Zeilen haben) */
  size: number;
  /** Quelltext; null = beim Zurückschreiben neu erzeugen */
  raw: string | null;
  /** Text bis zum nächsten Block und leere Absätze darin */
  gap: string;
  empty: number;
  /** nur Listen: die Punkte einzeln, damit ein Häkchen nicht die ganze Liste neu schreibt */
  items?: { raw: string; gap: string }[];
};
export type Parsed = { doc: JSONContent; lead: string; leadEmpty: number; blocks: Block[] };

type Point = { line: number; column: number; offset: number };
type Tree = {
  type: string;
  tagName?: string;
  value?: string;
  properties?: Record<string, unknown>;
  children?: Tree[];
  position?: { start: Point; end: Point };
};
type Marks = NonNullable<JSONContent['marks']>;
type Piece = { nodes: JSONContent[]; start: Point; end: Point; items?: { start: Point; end: Point }[] };

class Unsupported extends Error {}

const MARKS: Record<string, string> = { strong: 'bold', em: 'italic', del: 'strike', code: 'code', u: 'underline' };
const BLOCKS = new Set(['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'blockquote', 'pre', 'hr', 'table']);

/** `[name]: adresse` und Fußnoten zeigt die Leseansicht woanders oder gar nicht; im Editor ginge das verloren */
const hasDefinition = (node: Tree): boolean => /efinition$/.test(node.type) || Boolean(node.children?.some(hasDefinition));

/** Zellen rechts neben der letzten Spalte zeigt die Leseansicht nicht; im Editor ginge ihr Text verloren */
const hasHiddenCells = (node: Tree): boolean =>
  node.type === 'table'
    ? node.children!.some((row) => row.children!.length > node.children![0]!.children!.length)
    : Boolean(node.children?.some(hasHiddenCells));

function toTree(text: string): Tree {
  let tree: Tree | undefined;
  let defines = false;
  Markdown({
    children: text,
    remarkPlugins: [remarkGfm, () => (root: unknown) => void (defines = hasDefinition(root as Tree) || hasHiddenCells(root as Tree))],
    // Vor der Weiterverarbeitung abgreifen: react-markdown baut diesen Baum danach um
    rehypePlugins: [
      rehypeUnderline,
      () => (root: unknown) => {
        tree = structuredClone(root) as Tree;
      },
    ],
  });
  if (defines) throw new Unsupported('definition');
  return tree!;
}

const isPhoto = (node: JSONContent) => node.type === 'photo';
const paragraph = (content: JSONContent[]): JSONContent => {
  if (content.some(isPhoto)) throw new Unsupported('photo');
  return content.length ? { type: 'paragraph', content } : { type: 'paragraph' };
};
/** Ein Foto steht immer allein auf seiner Zeile */
const lineNode = (line: JSONContent[]): JSONContent => (line.length === 1 && isPhoto(line[0]!) ? line[0]! : paragraph(line));
const plain = (node: Tree): string => node.value ?? (node.children ?? []).map(plain).join('');

/** null = Darin ist etwas, das der Editor nicht darstellen kann */
export function parseNote(text: string): Parsed | null {
  if (isTooComplex(text)) return null;
  try {
    return parse(text);
  } catch (error) {
    // RangeError: zu tief verschachtelt
    if (error instanceof Unsupported || error instanceof RangeError) return null;
    throw error;
  }
}

const letters = (text: string) => text.replace(/\s/g, '').length;
const textOf = (node: JSONContent): string => node.text ?? (node.content ?? []).map(textOf).join('');

function parse(source: string): Parsed {
  /** Zeichen der leeren Kästchen: Sie stehen im gelesenen Text, im Editor sind sie ein Kästchen */
  let boxes = 0;

  /** Text in Zeilen; Zeilenumbrüche innerhalb von Fettdruck teilen auch den Fettdruck */
  function toLines(nodes: Tree[], marks: Marks = [], lines: JSONContent[][] = [[]]): JSONContent[][] {
    for (const node of nodes) {
      if (node.type === 'text' || node.type === 'raw') {
        // HTML zeigt die Leseansicht als gewöhnlichen Text
        node.value!.split('\n').forEach((value, i) => {
          if (i) lines.push([]);
          if (value) lines.at(-1)!.push(marks.length ? { type: 'text', text: value, marks } : { type: 'text', text: value });
        });
      } else if (node.tagName === 'br') {
        // danach folgt immer ein Text mit dem Umbruch
      } else if (node.tagName === 'img' && !marks.length) {
        const { src, alt, title } = node.properties ?? {};
        const path = photoFromAddress(src);
        if (!path || title || !isPlainAlt(String(alt ?? ''))) throw new Unsupported('img');
        lines.at(-1)!.push({ type: 'photo', attrs: { path, alt: String(alt ?? '') } });
      } else if (node.tagName && MARKS[node.tagName]) {
        toLines(node.children ?? [], [...marks, { type: MARKS[node.tagName]! }], lines);
      } else if (node.tagName === 'a' && !node.properties?.dataFootnoteRef) {
        const at = node.position?.start.offset;
        const written = at !== undefined && /[[<]/.test(source[at] ?? '');
        const { href = '', title = null } = node.properties ?? {};
        toLines(node.children ?? [], written ? [...marks, { type: 'link', attrs: { href, title } }] : marks, lines);
      } else throw new Unsupported(node.tagName ?? node.type);
    }
    return lines;
  }

  /** Absatz mit Fotos: Jedes Foto und jedes Stück Text dazwischen wird ein eigener Teil */
  function aroundPhotos(node: Tree, start: Point, end: Point): Piece[] {
    const nodes = toLines(node.children ?? []).map(lineNode);
    if (!nodes.some(isPhoto)) return [{ nodes, start, end }];
    const point = (offset: number): Point => {
      const above = source.slice(0, offset);
      return { offset, line: above.split('\n').length, column: offset - above.lastIndexOf('\n') };
    };
    const images = node.children!.filter((c) => c.tagName === 'img').map((c) => c.position!);
    const pieces: Piece[] = [];
    let from = start.offset;
    const text = (to: number, lines: JSONContent[]) => {
      const raw = source.slice(from, to);
      const first = from + raw.length - raw.trimStart().length;
      const last = from + raw.trimEnd().length;
      // Umbruch mit Rückstrich: gehört zu beiden Zeilen
      if ((from !== start.offset && raw.startsWith('\\')) || (/(?:^|[^\\])(?:\\\\)*\\$/.test(source.slice(first, last)) && to !== end.offset)) throw new Unsupported('photo');
      if (lines.length) pieces.push({ nodes: lines, start: point(first), end: point(last) });
    };
    let run: JSONContent[] = [];
    for (const line of nodes) {
      if (!isPhoto(line)) {
        run.push(line);
        continue;
      }
      const at = images.shift()!;
      text(at.start.offset, run);
      run = [];
      pieces.push({ nodes: [line], start: at.start, end: at.end });
      from = at.end.offset;
    }
    text(end.offset, run);
    return pieces;
  }

  function toPieces(children: Tree[], from: Point): Piece[] {
    const pieces: Piece[] = [];
    let run: Tree[] = [];
    const endRun = () => {
      if (run.length) {
        const nodes = toLines(run).map(paragraph);
        // Von selbst verlinkte Adressen kennen ihre Stelle im Text nicht: dann aus der Zahl der Zeilen ableiten
        const above = pieces.at(-1)?.end;
        const start = run[0]!.position?.start ?? (above ? { ...above, line: above.line + 1 } : from);
        const end = run.at(-1)!.position?.end ?? { ...start, line: start.line + nodes.length - 1 };
        pieces.push({ nodes, start, end });
      }
      run = [];
    };
    children.forEach((child, i) => {
      const betweenBlocks = child.type === 'text' && !child.position && child.value === '\n' && children[i - 1]?.tagName !== 'br';
      if (betweenBlocks) return endRun();
      if (!BLOCKS.has(child.tagName ?? '')) return void run.push(child);
      endRun();
      pieces.push(...toBlock(child));
    });
    endRun();
    return pieces;
  }

  /** Teile hintereinander, mit leeren Absätzen für die Leerzeilen dazwischen */
  function join(pieces: Piece[]): { content: JSONContent[]; empty: number[] } {
    const content: JSONContent[] = [];
    const empty = pieces.map((piece, i) => {
      content.push(...piece.nodes);
      const next = pieces[i + 1];
      if (!next) return 0;
      const blank = Math.max(0, next.start.line - piece.end.line - 1);
      const textOnly = piece.nodes.at(-1)!.type === 'paragraph' && next.nodes[0]!.type === 'paragraph';
      // Zwischen Absatz und Liste, Überschrift usw. ist eine Leerzeile üblich und kein eigener Absatz
      const count = textOnly ? blank : Math.max(0, blank - 1);
      for (let n = 0; n < count; n++) content.push({ type: 'paragraph' });
      return count;
    });
    return { content, empty };
  }

  function toItem(li: Tree): JSONContent {
    let children = li.children ?? [];
    let checked: boolean | null = null;
    const first = children.find((c) => c.position || c.tagName);
    const holder = first?.tagName === 'p' ? first : li;
    const inner = holder.children ?? [];
    const box = inner.findIndex((c) => c.tagName === 'input');
    if (box >= 0) {
      checked = Boolean(inner[box]!.properties?.checked);
      const rest = inner.slice(box + 2);
      if (holder === li) children = rest;
      else children = children.map((c) => (c === holder ? { ...holder, children: rest } : c));
    } else {
      // Ein leerer Abhak-Punkt ist für Markdown noch keiner
      const below = children.findIndex((c) => c !== holder && BLOCKS.has(c.tagName ?? ''));
      const own = holder === li ? plain({ type: 'root', children: below < 0 ? children : children.slice(0, below) }) : plain(holder);
      // `\[ ]` ist dagegen gewöhnlicher Text
      const from = first?.position?.start.offset ?? 0;
      if (/^\s*\[[ xX]\]\s*$/.test(own) && source[from] === '[') {
        checked = !own.includes('[ ]');
        boxes += letters(own);
        children = below < 0 ? [] : children.slice(below);
      }
    }
    const { content } = join(toPieces(children, li.position!.start));
    if (content.some(isPhoto)) throw new Unsupported('photo');
    // Der Editor braucht in jedem Punkt zuerst eine Textzeile
    if (content[0]?.type !== 'paragraph') content.unshift({ type: 'paragraph' });
    return checked === null ? { type: 'listItem', content } : { type: 'taskItem', attrs: { checked }, content };
  }

  function toBlock(node: Tree): Piece[] {
    const { start, end } = node.position ?? {};
    if (!start || !end) throw new Unsupported(node.tagName);
    const children = node.children ?? [];
    const one = (block: JSONContent): Piece[] => [{ nodes: [block], start, end }];
    switch (node.tagName) {
      case 'p':
        return aroundPhotos(node, start, end);
      case 'hr':
        return one({ type: 'horizontalRule' });
      case 'blockquote': {
        const { content } = join(toPieces(children, start));
        if (content.some(isPhoto)) throw new Unsupported('photo');
        return one({ type: 'blockquote', content: content.length ? content : [{ type: 'paragraph' }] });
      }
      case 'pre': {
        const code = children[0];
        const name = (code?.properties?.className as string[] | undefined)?.find((c) => c.startsWith('language-'));
        const value = (code ? plain(code) : '').replace(/\n$/, '');
        return one({ type: 'codeBlock', attrs: { language: name?.slice(9) ?? null }, ...(value ? { content: [{ type: 'text', text: value }] } : {}) });
      }
      case 'table': {
        const rows = children.flatMap((part) => (part.children ?? []).filter((c) => c.tagName === 'tr'));
        const cells = (row: Tree) => (row.children ?? []).filter((c) => c.tagName === 'th' || c.tagName === 'td');
        return one({
          type: 'table',
          content: rows.map((row) => ({
            type: 'tableRow',
            content: cells(row).map((cell) => ({
              type: cell.tagName === 'th' ? 'tableHeader' : 'tableCell',
              attrs: { align: cell.properties?.align ?? null },
              content: [paragraph(toLines(cell.children ?? []).flat())],
            })),
          })),
        });
      }
      case 'ul':
      case 'ol': {
        const pieces: Piece[] = [];
        for (const li of children.filter((c) => c.tagName === 'li')) {
          const item = toItem(li);
          const type = node.tagName === 'ol' ? 'orderedList' : item.type === 'taskItem' ? 'taskList' : 'bulletList';
          if (type === 'orderedList' && item.type === 'taskItem') throw new Unsupported('ol');
          const at = li.position!;
          const last = pieces.at(-1);
          // Punkte mit und ohne Kästchen in einer Liste: im Editor zwei Listen direkt hintereinander
          if (last && last.nodes[0]!.type === type) {
            last.nodes[0]!.content!.push(item);
            last.items!.push(at);
            last.end = at.end;
          } else {
            const attrs = type === 'orderedList' ? { attrs: { start: Number(node.properties?.start ?? 1) } } : {};
            pieces.push({ nodes: [{ type, ...attrs, content: [item] }], start: at.start, end: at.end, items: [at] });
          }
        }
        return pieces;
      }
      default: {
        const lines = toLines(children);
        if (lines.length > 1) throw new Unsupported('heading');
        return one({ ...paragraph(lines[0]!), type: 'heading', attrs: { level: Number(node.tagName!.slice(1)) } });
      }
    }
  }

  const root = toTree(source);
  // Ein eigener HTML-Block, Bild oder Fußnoten auf oberster Ebene
  if (root.children?.some((c) => !(c.type === 'text' && !c.position) && !BLOCKS.has(c.tagName ?? ''))) throw new Unsupported('root');
  const pieces = toPieces(root.children ?? [], { line: 1, column: 1, offset: 0 });
  const { content, empty } = join(pieces);
  // Letzte Sicherung: Fehlt auch nur ein Zeichen, öffnet die Notiz lieber im einfachen Textfeld
  if (letters(textOf({ type: 'doc', content })) + boxes !== letters(plain(root))) throw new Unsupported('text');
  const slice = (from: number, to: number) => source.slice(from, to);
  const blocks = pieces.map((piece, i): Block => {
    const next = pieces[i + 1];
    const raw = slice(piece.start.offset, piece.end.offset);
    const type = piece.nodes[0]!.type;
    const gap = slice(piece.end.offset, next ? next.start.offset : source.length);
    // Steht zwischen den Blöcken etwas, das niemand anzeigt, könnte es verloren gehen
    if (gap.trim()) throw new Unsupported('gap');
    const flush = piece.start.column === 1;
    const open = type === 'codeBlock' && !/(?:^|\n)[ \t]*(?:```|~~~)[`~]*[ \t]*$/.test(raw.slice(3));
    const itemsFlush = flush && piece.items?.every((item) => item.start.column === 1);
    return {
      size: piece.nodes.length,
      raw: type === 'paragraph' || type === 'photo' || type === 'table' || (flush && !open && (!piece.items || itemsFlush)) ? raw : null,
      gap,
      empty: empty[i]!,
      items: itemsFlush
        ? piece.items!.map((item, n, all) => ({
            raw: slice(item.start.offset, item.end.offset),
            gap: all[n + 1] ? slice(item.end.offset, all[n + 1]!.start.offset) : '',
          }))
        : undefined,
    };
  });
  const lead = source.slice(0, pieces[0]?.start.offset ?? source.length);
  if (lead.trim()) throw new Unsupported('lead');
  const leadEmpty = pieces.length ? pieces[0]!.start.line - 1 : 0;
  const before = Array.from({ length: leadEmpty }, () => ({ type: 'paragraph' }));
  const all = [...before, ...content];
  return { doc: { type: 'doc', content: all.length ? all : [{ type: 'paragraph' }] }, lead, leadEmpty, blocks };
}

