import type { Editor } from '@tiptap/react';
import { t } from '@/shared/i18n';
import { notify } from '@/shared/ui/notify';

/** Gleich nach dem Entfernen im Text: „Rückgängig“ anbieten */
export function undoRemoval(editor: Editor, message: string): void {
  const after = editor.state.doc;
  notify.undo(message, () => {
    if (editor.isDestroyed) return;
    // Nach weiteren Änderungen nähme „Rückgängig“ etwas anderes zurück
    if (editor.state.doc.eq(after)) editor.commands.undo();
    else notify.important(t('notes.table.undoLate'));
  });
}
