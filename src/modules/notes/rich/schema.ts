import { Mark, markInputRule, type Extensions } from '@tiptap/react';
import { TaskItem, TaskList } from '@tiptap/extension-list';
import StarterKit from '@tiptap/starter-kit';
import { t } from '@/shared/i18n';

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

/** Alles, was der Editor darstellen kann. Was hier fehlt (Tabellen, Bilder, Fußnoten), öffnet im einfachen Textfeld. */
export const extensions: Extensions = [
  StarterKit.configure({
    code: false,
    // Unterstreichen kennt Markdown nicht
    underline: false,
    // Hängt sonst von selbst eine leere Zeile an
    trailingNode: false,
    // Adressen verlinkt schon die Leseansicht; hier bleiben sie gewöhnlicher Text
    link: { openOnClick: false, autolink: false, linkOnPaste: false },
  }),
  InlineCode,
  TaskList,
  TaskItem.configure({ nested: true, a11y: { checkboxLabel: (node) => node.firstChild?.textContent || t('notes.format.check') } }),
];
