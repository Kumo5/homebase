import { mergeAttributes, Node as TiptapNode } from '@tiptap/react';
import type { Node } from '@tiptap/pm/model';
import { NodeSelection, Selection, TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state';
import { cleanAlt, isDrawing, isPhotoPath } from '../data/photoText';

/**
 * Ein Foto auf einer eigenen Zeile. Bewusst nicht in der Gruppe „block“: So kann es nie in eine Liste, ein Zitat oder
 * eine Tabelle geraten, wo es Markdown nicht eindeutig wiedergäbe. Auch Zeichnungen und Aufnahmen sind so ein Baustein. Angezeigt wird es erst im Textfeld (PhotoView).
 */
export const Photo = TiptapNode.create({
  name: 'photo',
  atom: true,
  addAttributes: () => ({ path: { default: null, rendered: false }, alt: { default: '', rendered: false } }),
  // Kopieren innerhalb der App; Bilder von anderen Seiten haben keinen solchen Pfad und bleiben draußen
  parseHTML: () => [
    {
      tag: 'img[data-photo]',
      getAttrs: (element) => {
        const path = element.getAttribute('data-photo');
        const alt = element.getAttribute('alt') ?? '';
        // Größe und Seite reisen beim Kopieren mit
        return isPhotoPath(path) ? { path, alt: cleanAlt(path, alt) } : false;
      },
    },
  ],
  renderHTML: ({ node, HTMLAttributes }) => ['img', mergeAttributes(HTMLAttributes, { 'data-photo': node.attrs.path as string, alt: node.attrs.alt as string })],
  renderText: () => '',
});

export function countPhotos(doc: Node): number {
  let count = 0;
  doc.forEach((node) => void (node.type.name === 'photo' && count++));
  return count;
}

/** Fotos unter der Zeile, in der man gerade ist (nie in einer Liste oder Tabelle); danach geht es darunter weiter */
export function insertPhotos(state: EditorState, photos: { path: string; alt: string }[], atEnd = false): Transaction {
  const { photo, paragraph } = state.schema.nodes;
  const { $to } = atEnd ? Selection.atEnd(state.doc) : state.selection;
  const line = $to.depth ? $to.node(1) : null;
  const replaces = line !== null && line.type === paragraph && !line.content.size;
  const at = !line ? $to.pos : replaces ? $to.before(1) : $to.after(1);
  const tr = state.tr;
  tr.replaceWith(at, replaces ? $to.after(1) : at, photos.map((attrs) => photo!.create(attrs)));
  return continueBelow(tr, at + photos.length * photo!.create().nodeSize);
}

/** Schreibstelle in den Absatz hinter `pos` setzen; fehlt er, kommt er dazu */
export function continueBelow(tr: Transaction, pos: number): Transaction {
  if (tr.doc.resolve(pos).nodeAfter?.type.name !== 'paragraph') tr.insert(pos, tr.doc.type.schema.nodes.paragraph!.create());
  return tr.setSelection(TextSelection.create(tr.doc, pos + 1)).scrollIntoView();
}

/** Foto oder Aufnahme an `pos` mit dem Baustein darüber oder darunter tauschen; null = steht schon am Rand */
export function movePhoto(state: EditorState, pos: number, by: -1 | 1): Transaction | null {
  const place = state.doc.resolve(pos);
  const node = place.nodeAfter;
  const other = by < 0 ? place.nodeBefore : state.doc.maybeChild(place.index() + 1);
  if (!node || !other) return null;
  const from = by < 0 ? pos - other.nodeSize : pos;
  return state.tr.replaceWith(from, from + node.nodeSize + other.nodeSize, by < 0 ? [node, other] : [other, node]);
}

export const selectedPhoto = (state: EditorState): NodeSelection | null =>
  state.selection instanceof NodeSelection && state.selection.node.type.name === 'photo' ? state.selection : null;

/** Rücktaste am Anfang der Zeile unter einem Foto: erst markieren, sonst wäre es mit einem Tipp zu viel weg */
export function selectPhotoAbove(state: EditorState): Transaction | null {
  const { $from, empty } = state.selection;
  if (!empty || $from.depth !== 1 || $from.parentOffset > 0) return null;
  const at = $from.before(1);
  const above = state.doc.resolve(at).nodeBefore;
  return above?.type.name === 'photo' ? state.tr.setSelection(NodeSelection.create(state.doc, at - above.nodeSize)).scrollIntoView() : null;
}

/** Bemaltes an seinen Platz: eine Zeichnung ersetzen, unter ein Foto einfügen. null = das Bild steht nicht mehr da. */
export function placeDrawing(state: EditorState, at: number | undefined, over: string, { path, alt }: { path: string; alt: string }): Transaction | null {
  const isIt = (n: Node | null) => n?.type.name === 'photo' && n.attrs.path === over;
  if (at === undefined || at >= state.doc.content.size || !isIt(state.doc.nodeAt(at))) {
    // Eine Änderung von außen hat den Text neu aufgebaut: Vielleicht steht es jetzt woanders
    at = undefined;
    state.doc.descendants((n, pos) => void (isIt(n) && (at ??= pos)));
  }
  if (at === undefined) return null;
  const node = state.doc.nodeAt(at)!;
  return isDrawing(node.attrs.alt as string)
    ? state.tr.setNodeMarkup(at, null, { ...node.attrs, path })
    : state.tr.insert(at + node.nodeSize, node.type.create({ path, alt }));
}
