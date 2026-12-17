import { useId, useState, type FormEvent } from 'react';
import { t } from '@/shared/i18n';
import { Button } from '@/shared/ui/button';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/shared/ui/dialog';
import { Label } from '@/shared/ui/label';
import type { ShoppingListRow } from '@/modules/shopping/api';
import { selectClass } from './MinimumFields';

/**
 * „Nachkaufen“: Auf welche Einkaufsliste? Vorbelegt mit der Ziel-Liste des Mindestbestands, sonst der zuletzt
 * benutzten Liste (die Seite rechnet das aus). Später (4c) auch für mehrere ausgewählte Posten.
 */
export function BuyAgainDialog({
  request,
  lists,
  onClose,
  onConfirm,
}: {
  /** null = geschlossen */
  request: { names: string[]; listId: string } | null;
  lists: readonly ShoppingListRow[];
  onClose: () => void;
  onConfirm: (listId: string) => Promise<void>;
}) {
  return (
    <Dialog open={request !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        {request ? <BuyAgainForm key={request.names.join('|')} request={request} lists={lists} onConfirm={onConfirm} /> : null}
      </DialogContent>
    </Dialog>
  );
}

function BuyAgainForm({
  request,
  lists,
  onConfirm,
}: {
  request: { names: string[]; listId: string };
  lists: readonly ShoppingListRow[];
  onConfirm: (listId: string) => Promise<void>;
}) {
  const id = useId();
  const [listId, setListId] = useState(lists.some((l) => l.id === request.listId) ? request.listId : (lists[0]?.id ?? ''));
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      await onConfirm(listId);
    } finally {
      setBusy(false);
    }
  }

  const title =
    request.names.length === 1
      ? t('pantry.buyAgain.titleOne', { name: request.names[0]! })
      : t('pantry.buyAgain.titleMany', { count: request.names.length });

  return (
    <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-5">
      <DialogHeader>
        <DialogTitle className="[overflow-wrap:anywhere]">{title}</DialogTitle>
        <DialogDescription>{t('pantry.buyAgain.text')}</DialogDescription>
      </DialogHeader>
      <div className="flex flex-col gap-2">
        <Label htmlFor={`${id}-list`} className="text-[15px]">
          {t('pantry.buyAgain.list')}
        </Label>
        <select id={`${id}-list`} value={listId} onChange={(e) => setListId(e.target.value)} className={selectClass}>
          {/* Keine Liste mehr da: es wird eine neue erste Liste angelegt */}
          {lists.length === 0 ? <option value="">{t('pantry.minimum.listNew')}</option> : null}
          {lists.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
        </select>
      </div>
      <DialogFooter className="gap-2">
        <DialogClose asChild>
          <Button type="button" variant="outline">
            {t('common.cancel')}
          </Button>
        </DialogClose>
        <Button type="submit" disabled={busy}>
          {t('pantry.buyAgain.confirm')}
        </Button>
      </DialogFooter>
    </form>
  );
}
