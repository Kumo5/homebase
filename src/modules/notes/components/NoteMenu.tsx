import { useState } from 'react';
import { Palette, Pin, PinOff, Trash2 } from 'lucide-react';
import { t } from '@/shared/i18n';
import { useHistoryOverlay } from '@/shared/lib/useHistoryOverlay';
import { useData } from '@/shared/sync/DataProvider';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/shared/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from '@/shared/ui/dropdown-menu';
import { showError } from '../data/hooks';
import { setColor, setPinned } from '../data/repository';
import type { NoteRow } from '../data/tables';
import { NoteColors } from './NoteColors';

type Target = { id: string; box: DOMRect };

/** Menü nach langem Drücken (oder Rechtsklick) auf eine Notiz. Alles darin geht auch in der Notiz selbst. */
export function useNoteMenu(notes: readonly NoteRow[], onDelete: (note: NoteRow) => void) {
  const { db, userId, householdId } = useData();
  const menu = useHistoryOverlay('note-menu');
  const colors = useHistoryOverlay('note-color', 'note-menu');
  const [target, setTarget] = useState<Target | null>(null);
  const note = notes.find((n) => n.id === target?.id);

  const open = (id: string, cell: Element | null | undefined) => {
    const box = cell?.getBoundingClientRect();
    if (!box) return;
    setTarget({ id, box });
    menu.show();
  };

  const element =
    target && note ? (
      <>
        <DropdownMenu open={menu.open} onOpenChange={(next) => !next && menu.hide()}>
          {/* Unsichtbarer Anker an der Stelle der Notiz */}
          <DropdownMenuTrigger asChild>
            <span aria-hidden className="pointer-events-none fixed" style={{ left: target.box.left, top: target.box.top, width: target.box.width, height: target.box.height }} />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="center" sideOffset={8} collisionPadding={16} className="max-w-72 min-w-60 p-2" onCloseAutoFocus={(e) => e.preventDefault()}>
            <DropdownMenuLabel className="line-clamp-2 text-[15px] font-semibold [overflow-wrap:anywhere]">{note.title}</DropdownMenuLabel>
            <DropdownMenuItem
              onSelect={(e) => {
                // Das Fenster tritt im Verlauf an die Stelle des Menüs (wie auf der Startseite)
                e.preventDefault();
                colors.show();
              }}
            >
              <Palette aria-hidden />
              {t('notes.color.change')}
            </DropdownMenuItem>
            <DropdownMenuItem
              onSelect={() => {
                setPinned(db, { userId, householdId }, note.id, !note.pinned).catch((e: unknown) => showError(e, 'Notiz anheften'));
              }}
            >
              {note.pinned ? <PinOff aria-hidden /> : <Pin aria-hidden />}
              {t(note.pinned ? 'notes.unpin' : 'notes.pin')}
            </DropdownMenuItem>
            <DropdownMenuItem variant="destructive" onSelect={() => onDelete(note)}>
              <Trash2 aria-hidden />
              {t('notes.delete')}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <Dialog ownStep open={colors.open} onOpenChange={(next) => !next && colors.hide()}>
          <DialogContent onCloseAutoFocus={(e) => e.preventDefault()}>
            <DialogTitle id="note-color-title" className="pr-10">
              {t('notes.color.change')}
            </DialogTitle>
            <DialogDescription className="-mt-2 line-clamp-2 [overflow-wrap:anywhere]">{note.title}</DialogDescription>
            <NoteColors
              labelId="note-color-title"
              value={note.color ?? null}
              onChange={(color) => {
                setColor(db, { userId, householdId }, note.id, color).catch((e: unknown) => showError(e, 'Farbe der Notiz'));
                colors.hide();
              }}
            />
          </DialogContent>
        </Dialog>
      </>
    ) : null;
  return { open, element };
}
