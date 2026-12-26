import { useId, useState, type FormEvent } from 'react';
import { t } from '@/shared/i18n';
import { useUnsaved } from '@/shared/lib/unsaved';
import { Button } from '@/shared/ui/button';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/shared/ui/sheet';
import type { ShoppingListRow } from '@/modules/shopping/api';
import { effectiveList } from '@/modules/shopping/api';
import { amountText, type MinimumInput } from '../data/minimums';
import type { MinimumRow, StockRow } from '../data/tables';
import { initialMinimumDraft, MinimumFields, minimumFromDraft, targetListMissing } from './MinimumFields';

export type MinimumTarget = { itemId: string; name: string; minimum: MinimumRow };

/**
 * Mindestbestand eines Artikels bearbeiten, ohne einen Posten zu öffnen (Filter „Nachkaufen“ zeigt auch Artikel,
 * von denen gerade nichts im Vorrat ist). Häkchen weg + Speichern = Mindestbestand entfernen.
 */
export function MinimumSheet({
  target,
  lists,
  stock,
  onClose,
  onSave,
}: {
  target: MinimumTarget | null;
  lists: readonly ShoppingListRow[];
  stock: readonly StockRow[];
  onClose: () => void;
  onSave: (target: MinimumTarget, input: MinimumInput | null) => Promise<void>;
}) {
  return (
    <Sheet open={target !== null} onOpenChange={(open) => !open && onClose()}>
      <SheetContent
        side="bottom"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          (event.currentTarget as HTMLElement | null)?.focus();
        }}
        className="mx-auto max-h-[92dvh] w-full max-w-lg overflow-y-auto sm:rounded-b-none"
      >
        {target ? (
          <MinimumForm key={target.itemId} target={target} lists={lists} stock={stock.filter((s) => s.item_id === target.itemId)} onSave={onSave} />
        ) : null}
      </SheetContent>
    </Sheet>
  );
}

function MinimumForm({
  target,
  lists,
  stock,
  onSave,
}: {
  target: MinimumTarget;
  lists: readonly ShoppingListRow[];
  stock: readonly StockRow[];
  onSave: (target: MinimumTarget, input: MinimumInput | null) => Promise<void>;
}) {
  const id = useId();
  const [draft, setDraft] = useState(() => initialMinimumDraft(target.minimum, lists, null));
  const [error, setError] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  useUnsaved(draft);
  const missingList = targetListMissing(target.minimum, lists) ? (effectiveList(lists, null)?.name ?? null) : null;

  async function submit(event: FormEvent) {
    event.preventDefault();
    let input: MinimumInput | null = null;
    if (draft.enabled) {
      const parsed = minimumFromDraft(draft);
      if (!parsed) {
        setError(t('pantry.stock.quantityInvalid'));
        return;
      }
      input = parsed;
    }
    setBusy(true);
    try {
      await onSave(target, input);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-5 px-4 pb-4">
      <SheetHeader className="px-0 pb-0">
        <SheetTitle className="text-[19px] font-semibold [overflow-wrap:anywhere]">{target.name}</SheetTitle>
        <SheetDescription>{t('pantry.minimum.sheetText')}</SheetDescription>
      </SheetHeader>
      <MinimumFields
        id={id}
        draft={draft}
        onChange={(next) => {
          setDraft(next);
          setError(undefined);
        }}
        lists={lists}
        counted={amountText(stock, target.minimum)}
        missingListHint={missingList}
        error={error}
        stockUnits={stock.filter((s) => !s.deleted_at).map((s) => ({ unit: s.unit, hasQuantity: s.quantity != null }))}
      />
      <Button type="submit" disabled={busy}>
        {t('pantry.stock.save')}
      </Button>
    </form>
  );
}
