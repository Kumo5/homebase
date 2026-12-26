import { useId, useState, type FormEvent } from 'react';
import { UNITS } from '@/shared/catalog/units';
import { t } from '@/shared/i18n';
import { useUnsaved } from '@/shared/lib/unsaved';
import { Button } from '@/shared/ui/button';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/shared/ui/dialog';
import { FormField } from '@/shared/ui/form-field';
import { Label } from '@/shared/ui/label';
import type { ListAmount, ShoppingListRow } from '@/modules/shopping/api';
import { selectClass } from './MinimumFields';

/** Was nachgekauft werden soll; bei einem Artikel mit Vorschlag für die Menge (fehlende Menge zum Mindestbestand) */
export type BuyAgainRequest = {
  items: { itemId: string; name: string }[];
  listId: string;
  /** nur bei einem Artikel: vorausgefüllte Menge (null = Feld leer) */
  amount: ListAmount | null;
  /** Einheit, die das Feld ohne Vorschlag anbietet (Einheit der Posten) */
  unit: string | null;
};

/**
 * „Nachkaufen“: Auf welche Einkaufsliste, wie viel? Liste vorbelegt mit der Ziel-Liste des Mindestbestands, sonst der
 * zuletzt benutzten. Menge (Wunsch 2026-12-19): fehlende Menge zum Mindestbestand vorausgefüllt und änderbar, ohne
 * Mindestbestand leer und freiwillig. Bei mehreren Artikeln (Auswahlmodus) bekommt jeder seine fehlende Menge.
 */
export function BuyAgainDialog({
  request,
  lists,
  onClose,
  onConfirm,
}: {
  /** null = geschlossen */
  request: BuyAgainRequest | null;
  lists: readonly ShoppingListRow[];
  onClose: () => void;
  /** amount: nur bei einem Artikel; null = ohne Menge */
  onConfirm: (listId: string, amount: ListAmount | null) => Promise<void>;
}) {
  return (
    <Dialog open={request !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        {request ? (
          <BuyAgainForm key={request.items.map((i) => i.itemId).join('|')} request={request} lists={lists} onConfirm={onConfirm} />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

/** „2“ → 2, „1,5“ → 1.5, leer → null, ungültig → undefined */
function parseAmount(text: string): number | null | undefined {
  const trimmed = text.trim();
  if (!trimmed) return null;
  const n = Number(trimmed.replace(',', '.'));
  return Number.isFinite(n) && n > 0 && n <= 100000 ? n : undefined;
}

function BuyAgainForm({
  request,
  lists,
  onConfirm,
}: {
  request: BuyAgainRequest;
  lists: readonly ShoppingListRow[];
  onConfirm: (listId: string, amount: ListAmount | null) => Promise<void>;
}) {
  const id = useId();
  const single = request.items.length === 1;
  const [listId, setListId] = useState(lists.some((l) => l.id === request.listId) ? request.listId : (lists[0]?.id ?? ''));
  const [quantity, setQuantity] = useState(request.amount ? String(request.amount.quantity).replace('.', ',') : '');
  const [unit, setUnit] = useState((request.amount ? request.amount.unit : request.unit) ?? '');
  const [error, setError] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  useUnsaved({ listId, quantity, unit });

  const unitOptions = UNITS.map((u) => u.value as string).filter((u) => u !== 'Stück');
  if (unit && !unitOptions.includes(unit)) unitOptions.push(unit);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const parsed = single ? parseAmount(quantity) : null;
    if (parsed === undefined) {
      setError(t('pantry.stock.quantityInvalid'));
      return;
    }
    setBusy(true);
    try {
      await onConfirm(listId, parsed === null ? null : { quantity: parsed, unit: unit || null });
    } finally {
      setBusy(false);
    }
  }

  const title = single
    ? t('pantry.buyAgain.titleOne', { name: request.items[0]!.name })
    : t('pantry.buyAgain.titleMany', { count: request.items.length });

  return (
    <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-5">
      <DialogHeader>
        <DialogTitle className="[overflow-wrap:anywhere]">{title}</DialogTitle>
        <DialogDescription>{single ? t('pantry.buyAgain.text') : t('pantry.buyAgain.textMany')}</DialogDescription>
      </DialogHeader>
      {single ? (
        <div className="grid grid-cols-2 gap-3">
          <FormField
            id={`${id}-quantity`}
            label={t('pantry.buyAgain.quantity')}
            inputMode="decimal"
            placeholder={t('pantry.buyAgain.quantityOptional')}
            value={quantity}
            onChange={(e) => {
              setQuantity(e.target.value);
              setError(undefined);
            }}
            error={error}
            autoComplete="off"
          />
          <div className="flex flex-col gap-2">
            <Label htmlFor={`${id}-unit`} className="text-[15px]">
              {t('pantry.stock.unit')}
            </Label>
            <select id={`${id}-unit`} value={unit} onChange={(e) => setUnit(e.target.value)} className={selectClass}>
              <option value="">{t('pantry.stock.unit.none')}</option>
              {unitOptions.map((u) => (
                <option key={u} value={u}>
                  {u}
                </option>
              ))}
            </select>
          </div>
        </div>
      ) : null}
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
