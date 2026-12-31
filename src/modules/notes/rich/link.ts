import { Extension } from '@tiptap/react';
import type { Mark, Node } from '@tiptap/pm/model';
import { Plugin, type EditorState, type Transaction } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { addressesIn } from '@/shared/lib/links';

export type LinkRange = { from: number; to: number; href: string; text: string; /** eine Adresse im gewöhnlichen Text, erst die Leseansicht macht einen Link daraus */ plain: boolean };

const linkOf = (node: Node): Mark | undefined => node.marks.find((m) => m.type.name === 'link');

/** Links und Adressen einer Zeile, Stellen ab ihrem Anfang */
function linksIn(line: Node): LinkRange[] {
  if (!line.isTextblock || line.type.spec.code) return [];
  const found: LinkRange[] = [];
  // Ein Zeichen je Stelle; was schon ein Link oder Code ist, zählt nicht als Adresse
  let free = '';
  line.forEach((child, from) => {
    const mark = linkOf(child);
    const text = child.text ?? '\n';
    free += mark || !child.isText || child.marks.some((m) => m.type.name === 'code') ? '\n'.repeat(child.nodeSize) : text;
    if (!mark) return;
    const last = found.at(-1);
    if (last?.to === from && last.href === mark.attrs.href) {
      last.to += child.nodeSize;
      last.text += text;
    } else found.push({ from, to: from + child.nodeSize, href: String(mark.attrs.href), text, plain: false });
  });
  return [...found, ...addressesIn(free).map((a) => ({ ...a, text: free.slice(a.from, a.to), plain: true }))];
}

/** Der Link, in den man gerade getippt hat. Am Rand zählt nicht: Dort schreibt man weiter. */
export function linkAt(state: EditorState): LinkRange | null {
  const { $from, empty } = state.selection;
  if (!empty || !$from.parent.isTextblock) return null;
  const start = $from.start();
  const link = linksIn($from.parent).find((l) => l.from < $from.parentOffset && $from.parentOffset < l.to);
  return link ? { ...link, from: start + link.from, to: start + link.to } : null;
}

/** Was „Link“ übernimmt: den Link unter der Schreibstelle oder den markierten Text einer Zeile */
export function linkStart(state: EditorState): { from: number; to: number; href: string; text: string } {
  const link = linkAt(state);
  if (link) return { ...link, text: link.plain || link.text === link.href ? '' : link.text };
  const { from, to, $from, $to } = state.selection;
  if (!$from.parent.isTextblock || !$from.sameParent($to)) return { from: to, to, href: '', text: '' };
  const text = state.doc.textBetween(from, to, ' ', ' ');
  // Eine markierte Adresse ist die Adresse, nicht der Text
  const [address] = addressesIn(text);
  return address && address.to - address.from === text.length ? { from, to, href: text, text: '' } : { from, to, href: '', text };
}

export function setLink(state: EditorState, { from, to }: { from: number; to: number }, href: string, text: string): Transaction {
  const type = state.schema.marks.link!;
  const mark = type.create({ href });
  const words = text || href;
  const tr = state.tr;
  if (state.doc.resolve(from).parent.type.spec.code) {
    // In einem Code-Block gibt es keine Links: in eine eigene Zeile darunter
    tr.insert(state.doc.resolve(to).after(), state.schema.nodes.paragraph!.create(null, state.schema.text(words, [mark])));
  } else if (from < to && state.doc.textBetween(from, to, ' ', ' ') === words) {
    // Nur die Adresse ist neu: Fettes darin bleibt fett
    tr.removeMark(from, to, type).addMark(from, to, mark);
  } else {
    const marks = state.doc.resolve(from).marksAcross(state.doc.resolve(to)) ?? [];
    tr.replaceWith(from, to, state.schema.text(words, mark.addToSet(marks.filter((m) => m.type !== type && m.type.name !== 'code'))));
  }
  return tr.setStoredMarks([]).scrollIntoView();
}

/** Aus dem Link wird wieder Text. Ist der Text selbst die Adresse, verschwindet er, sonst bliebe es ein Link. */
export function removeLink(state: EditorState, link: LinkRange): Transaction {
  const [address] = addressesIn(link.text);
  const itself = link.plain || (address && address.from === 0 && address.to === link.text.length);
  return itself ? state.tr.delete(link.from, link.to) : state.tr.removeMark(link.from, link.to, state.schema.marks.link!);
}

/** Adressen sehen schon beim Schreiben wie Links aus. Nur Anzeige, am Text ändert sich nichts. */
export const NoteLinks = Extension.create({
  name: 'noteLinks',
  addProseMirrorPlugins() {
    const draw = (doc: Node) => {
      const marks: Decoration[] = [];
      doc.descendants((node, pos) => {
        for (const link of linksIn(node)) if (link.plain) marks.push(Decoration.inline(pos + 1 + link.from, pos + 1 + link.to, { class: 'note-address' }));
        return !node.isTextblock;
      });
      return DecorationSet.create(doc, marks);
    };
    return [
      new Plugin<DecorationSet>({
        state: { init: (_, state) => draw(state.doc), apply: (tr, old) => (tr.docChanged ? draw(tr.doc) : old) },
        props: {
          decorations(state) {
            return this.getState(state);
          },
        },
      }),
    ];
  },
});
