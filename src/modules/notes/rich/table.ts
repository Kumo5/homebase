import { Extension, type Editor } from '@tiptap/react';
import type { Node, ResolvedPos } from '@tiptap/pm/model';
import { Plugin, TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state';
import { selectedRect } from '@tiptap/pm/tables';

/** Bedienung der Tabellen im Notizen-Editor: anlegen, Eingabetaste, Zeilen und Spalten, Einfügen aus anderen Programmen */
type Spot = { table: Node; tablePos: number; row: number; column: number };

/** Tabelle und Zelle, in der geschrieben wird */
export function tableAt($pos: ResolvedPos): Spot | null {
  for (let depth = $pos.depth; depth > 0; depth--) {
    if ($pos.node(depth).type.name !== 'table') continue;
    return { table: $pos.node(depth), tablePos: $pos.before(depth), row: $pos.index(depth), column: $pos.depth > depth ? $pos.index(depth + 1) : 0 };
  }
  return null;
}

const isEmpty = (node: Node) => !node.textContent.trim();

/** Schreibstelle in den Absatz hinter `pos` setzen; fehlt er, kommt er dazu */
function continueBelow(tr: Transaction, pos: number): Transaction {
  if (tr.doc.resolve(pos).nodeAfter?.type.name !== 'paragraph') tr.insert(pos, tr.doc.type.schema.nodes.paragraph!.create());
  return tr.setSelection(TextSelection.create(tr.doc, pos + 1)).scrollIntoView();
}

/** Neue Tabelle mit zwei Spalten unter der Zeile, in der man gerade ist (nie in einer Liste oder einem Zitat) */
export function insertTable(state: EditorState): Transaction {
  const { nodes } = state.schema;
  const { $from } = state.selection;
  const cells = (type: string) => [0, 1].map(() => nodes[type]!.create(null, nodes.paragraph!.create()));
  const table = nodes.table!.create(null, ['tableHeader', 'tableCell', 'tableCell'].map((type) => nodes.tableRow!.create(null, cells(type))));
  const tr = state.tr;
  const line = $from.depth ? $from.node(1) : null;
  const replaces = line?.type.name === 'paragraph' && !line.content.size;
  const at = !line ? $from.pos : replaces ? $from.before(1) : $from.after(1);
  tr.replaceWith(at, replaces ? $from.after(1) : at, table);
  const below = at + table.nodeSize;
  if (tr.doc.resolve(below).nodeAfter?.type.name !== 'paragraph') tr.insert(below, nodes.paragraph!.create());
  return tr.setSelection(TextSelection.create(tr.doc, at + 4)).scrollIntoView();
}

/** Eingabetaste in einer Zelle: nächste Zelle, am Ende eine neue Zeile; in einer leeren letzten Zeile geht es darunter weiter */
function enter(editor: Editor): boolean {
  const { state, view } = editor;
  const spot = tableAt(state.selection.$from);
  if (!spot) return false;
  const { table, tablePos, row } = spot;
  const last = table.childCount - 1;
  if (row === last && row > 0 && isEmpty(table.child(row)) && !isEmpty(table)) {
    const end = tablePos + table.nodeSize;
    const start = end - 1 - table.child(row).nodeSize;
    view.dispatch(continueBelow(state.tr.delete(start, end - 1), end - table.child(row).nodeSize));
    return true;
  }
  if (editor.commands.goToNextCell()) return true;
  return editor.chain().addRowAfter().goToNextCell().run();
}

/** Was „− Zeile“ oder „− Spalte“ wegnimmt: am PC können mehrere Zellen markiert sein. `whole` = nichts bliebe übrig */
export function removalAt(state: EditorState, what: 'row' | 'column' | 'table'): { whole: boolean; text: string } {
  const { table, top, bottom, left, right, map } = selectedRect(state);
  const whole = what === 'table' || (what === 'row' ? bottom - top === map.height : right - left === map.width);
  let text = '';
  table.forEach((row, _at, y) =>
    row.forEach((cell, _cellAt, x) => {
      if (whole || (what === 'row' ? y >= top && y < bottom : x >= left && x < right)) text += cell.textContent;
    }),
  );
  return { whole, text: text.trim() };
}

/** Zeile oder Spalte weg; mit der letzten verschwindet die ganze Tabelle. true = gelöscht, und es stand etwas darin */
export function removeFromTable(editor: Editor, what: 'row' | 'column' | 'table'): boolean {
  if (!tableAt(editor.state.selection.$from)) return false;
  const { whole, text } = removalAt(editor.state, what);
  const chain = editor.chain().focus();
  const done = (whole ? chain.deleteTable() : what === 'row' ? chain.deleteRow() : chain.deleteColumn()).run();
  return done && text !== '';
}

/** Kopfzellen genau in der ersten Zeile, eine Ausrichtung je Spalte: Etwas anderes kann Markdown nicht ausdrücken */
export function fixHeaders(state: EditorState): Transaction | null {
  const { tableHeader, tableCell } = state.schema.nodes;
  const tr = state.tr;
  state.doc.descendants((node, pos) => {
    if (node.isTextblock) return false;
    if (node.type.name !== 'table') return true;
    node.forEach((row, rowAt, index) => {
      const type = index ? tableCell! : tableHeader!;
      row.forEach((cell, cellAt, column) => {
        const align: unknown = node.child(0).maybeChild(column)?.attrs.align ?? null;
        if (cell.type !== type || cell.attrs.align !== align) tr.setNodeMarkup(pos + 1 + rowAt + 1 + cellAt, type, { ...cell.attrs, align });
      });
    });
    return false;
  });
  return tr.docChanged ? tr : null;
}

/** Tabellen aus Webseiten und Büroprogrammen: In jeder Zelle bleibt eine Zeile Text */
export function flattenCells(html: string): string {
  if (!/<table/i.test(html)) return html;
  const { body } = new DOMParser().parseFromString(html, 'text/html');
  for (const cell of body.querySelectorAll('td, th')) {
    if (cell.parentElement?.closest('td, th')) continue;
    for (const el of cell.querySelectorAll('p,div,ul,ol,li,h1,h2,h3,h4,h5,h6,blockquote,pre,hr,br,table,thead,tbody,tfoot,tr,td,th,caption')) {
      el.after(' ');
      el.replaceWith(...el.childNodes);
    }
  }
  return body.innerHTML;
}

export const NoteTables = Extension.create({
  name: 'noteTables',
  // vor den Listen, die sonst die Eingabetaste nehmen
  priority: 1000,
  addKeyboardShortcuts() {
    return { Enter: () => enter(this.editor), 'Shift-Enter': () => enter(this.editor), 'Mod-Enter': () => enter(this.editor) };
  },
  addProseMirrorPlugins() {
    return [
      new Plugin({
        appendTransaction: (transactions, _old, state) => (transactions.some((tr) => tr.docChanged) ? fixHeaders(state) : null),
        props: {
          transformPastedHTML: flattenCells,
          handlePaste(view, _event, slice) {
            const { state } = view;
            if (!tableAt(state.selection.$from)) return false;
            // Nur eine Tabelle: deren Zellen verteilt prosemirror-tables auf diese Tabelle
            if (slice.content.childCount === 1 && slice.content.firstChild!.type.name.startsWith('table')) return false;
            // Mehrere Zeilen in eine Zelle: hintereinander, sonst zerfiele die Tabelle
            const inline: Node[] = [];
            slice.content.descendants((node) => {
              if (!node.isTextblock) return true;
              if (inline.length && node.content.size) inline.push(state.schema.text(' '));
              node.forEach((child) => void inline.push(child.isText ? child : state.schema.text(' ')));
              return false;
            });
            if (!inline.length) slice.content.forEach((node) => void (node.isText && inline.push(node)));
            if (inline.length) view.dispatch(state.tr.replaceWith(state.selection.from, state.selection.to, inline).scrollIntoView());
            return true;
          },
          // Unter einer Tabelle am Ende der Notiz steht noch keine Zeile, in die man tippen könnte
          handleDOMEvents: {
            click(view, event) {
              const last = view.state.doc.lastChild;
              const box = view.dom.lastElementChild?.getBoundingClientRect();
              if (last?.type.name !== 'table' || !box || event.clientY <= box.bottom) return false;
              view.dispatch(continueBelow(view.state.tr, view.state.doc.content.size));
              view.focus();
              return true;
            },
          },
        },
      }),
    ];
  },
});
