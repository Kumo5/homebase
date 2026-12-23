import { InputRule, Mark, markInputRule, type AnyExtension, type Extensions } from '@tiptap/react';
import { TaskItem, TaskList } from '@tiptap/extension-list';
import { Table, TableCell, TableHeader, TableRow } from '@tiptap/extension-table';
import StarterKit from '@tiptap/starter-kit';
import { t } from '@/shared/i18n';
import { Photo } from './photo';
import { tableAt } from './table';

/** Wie in Tiptap, darf aber auch in fettem Text stehen (Markdown erlaubt das) */
const InlineCode = Mark.create({
  name: 'code',
  excludes: '',
  code: true,
  parseHTML: () => [{ tag: 'code' }],
  renderHTML: () => ['code', 0],
  addInputRules() {
    return [markInputRule({ find: /(?:^|\s)(`(?!\s)([^`]+)`)$/, type: this.type })];
  },
});

/** In einer Zelle steht eine Zeile Text; verbundene Zellen und feste Breiten kennt Markdown nicht */
const simpleCell = {
  content: 'paragraph',
  addAttributes(this: { parent?: (() => Record<string, object>) | null }) {
    const one = { default: 1, rendered: false, parseHTML: () => 1 };
    return { ...this.parent?.(), colspan: one, rowspan: one, colwidth: { default: null, rendered: false, parseHTML: () => null } };
  },
};

/** „---“ wird zur Trennlinie, aber nicht in einer Zelle: Dort zerrisse sie die Tabelle */
const Basics = StarterKit.extend({
  addExtensions() {
    return (this.parent?.() ?? []).map((extension: AnyExtension) =>
      extension.name === 'doc'
        ? extension.extend({ content: '(block | photo)+' })
        : extension.name !== 'horizontalRule'
        ? extension
        : extension.extend({
            addInputRules() {
              return ((this.parent?.() ?? []) as InputRule[]).map(
                (rule) => new InputRule({ find: rule.find, handler: (props) => (tableAt(props.state.selection.$from) ? null : rule.handler(props)) }),
              );
            },
          }),
    );
  },
});

/** Alles, was der Editor darstellen kann. Was hier fehlt (Bilder von Webseiten, Fußnoten), öffnet im einfachen Textfeld. */
export const extensions: Extensions = [
  Basics.configure({
    code: false,
    // Hängt sonst von selbst eine leere Zeile an
    trailingNode: false,
    // Adressen verlinkt schon die Leseansicht; hier bleiben sie gewöhnlicher Text
    link: { openOnClick: false, autolink: false, linkOnPaste: false },
  }),
  InlineCode,
  Photo,
  Table.configure({ cellMinWidth: 104 }),
  TableRow,
  TableHeader.extend(simpleCell),
  TableCell.extend(simpleCell),
  TaskList,
  TaskItem.configure({ nested: true, a11y: { checkboxLabel: (node) => node.firstChild?.textContent || t('notes.format.check') } }),
];
