import { mergeAttributes, Node as TiptapNode } from '@tiptap/react';
import type { Node } from '@tiptap/pm/model';
import { NodeSelection, Selection, TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state';
import { t } from '@/shared/i18n';
import { isPhotoPath, newPhotoAlt, photoLook, withPhotoLook } from '../data/photoText';

/**
 * Ein Foto auf einer eigenen Zeile. Bewusst nicht in der Gruppe „block“: So kann es nie in eine Liste, ein Zitat oder
 * eine Tabelle geraten, wo es Markdown nicht eindeutig wiedergäbe. Angezeigt wird es erst im Textfeld (PhotoView).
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
        return isPhotoPath(path) ? { path, alt: withPhotoLook(t('notes.photo'), photoLook(alt)) } : false;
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
export function insertPhotos(state: EditorState, paths: string[], atEnd = false): Transaction {
  const { photo, paragraph } = state.schema.nodes;
  const { $to } = atEnd ? Selection.atEnd(state.doc) : state.selection;
  const line = $to.depth ? $to.node(1) : null;
  const replaces = line !== null && line.type === paragraph && !line.content.size;
  const at = !line ? $to.pos : replaces ? $to.before(1) : $to.after(1);
  const tr = state.tr;
  tr.replaceWith(at, replaces ? $to.after(1) : at, paths.map((path) => photo!.create({ path, alt: newPhotoAlt(t('notes.photo')) })));
  return continueBelow(tr, at + paths.length * photo!.create().nodeSize);
}

/** Schreibstelle in den Absatz hinter `pos` setzen; fehlt er, kommt er dazu */
export function continueBelow(tr: Transaction, pos: number): Transaction {
  if (tr.doc.resolve(pos).nodeAfter?.type.name !== 'paragraph') tr.insert(pos, tr.doc.type.schema.nodes.paragraph!.create());
  return tr.setSelection(TextSelection.create(tr.doc, pos + 1)).scrollIntoView();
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
