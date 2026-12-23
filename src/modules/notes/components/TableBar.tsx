import { Minus, Plus, Trash2 } from 'lucide-react';
import type { Editor } from '@tiptap/react';
import { t } from '@/shared/i18n';
import { Button } from '@/shared/ui/button';
import { notify } from '@/shared/ui/notify';
import { removeFromTable } from '../rich/table';

/** Zeilen und Spalten; erscheint nur, solange man in einer Tabelle schreibt */
export function TableBar({ editor }: { editor: Editor }) {
  function remove(what: 'row' | 'column' | 'table') {
    if (!removeFromTable(editor, what)) return;
    const after = editor.state.doc;
    notify.undo(t(`notes.table.removed.${what}`), () => {
      if (editor.isDestroyed) return;
      // Nach weiteren Änderungen nähme „Rückgängig“ etwas anderes zurück
      if (editor.state.doc.eq(after)) editor.commands.undo();
      else notify.important(t('notes.table.undoLate'));
    });
  }
  const actions = [
    { key: 'addRow', icon: Plus, text: 'notes.table.row', run: () => editor.chain().focus().addRowAfter().run() },
    { key: 'addColumn', icon: Plus, text: 'notes.table.column', run: () => editor.chain().focus().addColumnAfter().goToNextCell().run() },
    { key: 'removeRow', icon: Minus, text: 'notes.table.row', run: () => remove('row') },
    { key: 'removeColumn', icon: Minus, text: 'notes.table.column', run: () => remove('column') },
  ] as const;
  // Der Text behält den Fokus, sonst klappt am Handy die Tastatur zu
  const keepFocus = { onPointerDown: (e: { preventDefault(): void }) => e.preventDefault(), onMouseDown: (e: { preventDefault(): void }) => e.preventDefault() };
  return (
    <div role="toolbar" aria-label={t('notes.table.label')} className="grid max-w-md grid-cols-[repeat(4,minmax(0,1fr))_2.75rem] gap-1">
      {actions.map(({ key, icon: Icon, text, run }) => (
        <Button key={key} type="button" variant="outline" className="gap-1 px-0 text-sm" aria-label={t(`notes.table.${key}`)} title={t(`notes.table.${key}`)} {...keepFocus} onClick={run}>
          <Icon className="size-4" aria-hidden />
          {t(text)}
        </Button>
      ))}
      <Button type="button" variant="outline" size="icon" className="text-destructive" aria-label={t('notes.table.remove')} title={t('notes.table.remove')} {...keepFocus} onClick={() => remove('table')}>
        <Trash2 aria-hidden />
      </Button>
    </div>
  );
}
