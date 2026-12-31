import { useEffect, useId, useState } from 'react';
import { ShoppingCart } from 'lucide-react';
import { inAddQueue, lastUsedListId } from '@/modules/shopping/api';
import { selectClass } from '@/shared/catalog/ItemFields';
import { t } from '@/shared/i18n';
import { useUnsaved } from '@/shared/lib/unsaved';
import { cn } from '@/shared/lib/utils';
import { useData } from '@/shared/sync/DataProvider';
import { Button } from '@/shared/ui/button';
import { Checkbox } from '@/shared/ui/checkbox';
import { Label } from '@/shared/ui/label';
import { notify } from '@/shared/ui/notify';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/shared/ui/sheet';
import { amountText } from '../data/amounts';
import { showError } from '../data/hooks';
import { isSettled, viewWeek, type ItemCheck, type Kitchen } from '../data/kitchen';
import { shopWeek, undoShopRecipe } from '../data/repository';
import { reason } from './describe';

type Props = { kitchen: Kitchen; monday: string; today: string; onClose: () => void };

/** „Einkauf für die Woche“: alles auf einmal, vor dem Eintragen steht die ganze Liste da */
export function WeekShopSheet({ open, ...props }: Props & { open: boolean }) {
  return (
    <Sheet open={open} onOpenChange={(next) => !next && props.onClose()}>
      <SheetContent
        side="bottom"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          (event.currentTarget as HTMLElement | null)?.focus();
        }}
        className="mx-auto max-h-[92dvh] w-full max-w-lg overflow-y-auto sm:rounded-b-none"
      >
        {open ? <Body {...props} /> : null}
      </SheetContent>
    </Sheet>
  );
}

function Body({ kitchen, monday, today, onClose }: Props) {
  const { db, userId, householdId } = useData();
  const listFieldId = useId();
  /** Von der Vorauswahl abweichend (Artikel-IDs): Fehlendes weggelassen, „Bitte prüfen“ dazugenommen */
  const [changed, setChanged] = useState<readonly string[]>([]);
  const [chosenList, setChosenList] = useState<string | null>(null);
  const [lastList, setLastList] = useState<string | null>(null);
  useEffect(() => {
    lastUsedListId(db, householdId).then(setLastList, () => undefined);
  }, [db, householdId]);
  const [busy, setBusy] = useState(false);
  useUnsaved({ changed: [...changed].sort(), chosenList });

  const { dishes, checks } = viewWeek(kitchen, monday, today);
  const rows = checks.filter((c) => c.result.state === 'need' || c.result.state === 'ask').sort((a, b) => Number(a.result.state === 'ask') - Number(b.result.state === 'ask'));
  const picked = (c: ItemCheck) => (c.result.state === 'need') !== changed.includes(c.itemId);
  const picks = rows.filter(picked);
  const rest = checks.length - rows.length;
  const settled = dishes.every(isSettled);
  const listId = (kitchen.lists.find((l) => l.id === (chosenList ?? lastList)) ?? kitchen.lists[0])?.id ?? null;
  const count = picks.length;

  async function shop() {
    if (busy) return;
    setBusy(true);
    try {
      const result = await inAddQueue(() => shopWeek(db, { userId, householdId }, { monday, listId, picks: new Set(picks.map((c) => c.itemId)) }, today));
      onClose();
      notify.undo(
        result.count ? t(result.count === 1 ? 'recipes.shop.added.one' : 'recipes.shop.added.many', { count: result.count }) : t('recipes.week.shop.settled'),
        () => {
          inAddQueue(() => undoShopRecipe(db, result)).catch((e: unknown) => showError(e, 'Wocheneinkauf rückgängig'));
        },
      );
    } catch (error) {
      showError(error, 'Einkauf für die Woche');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-4 px-4 pb-4">
      <SheetHeader className="px-0 pr-10 pb-0">
        <SheetTitle>{t('recipes.week.shop')}</SheetTitle>
        <SheetDescription>{t(dishes.length === 1 ? 'recipes.week.shop.dish' : 'recipes.week.shop.dishes', { count: dishes.length })}</SheetDescription>
      </SheetHeader>
      {rows.length ? (
        <ul className="divide-y divide-border rounded-2xl border border-border bg-card px-4">
          {rows.map((c) => (
            <li key={c.itemId}>
              <label className="flex min-h-14 cursor-pointer items-center gap-3 py-2">
                <Checkbox checked={picked(c)} onCheckedChange={() => setChanged(changed.includes(c.itemId) ? changed.filter((id) => id !== c.itemId) : [...changed, c.itemId])} />
                <span className="min-w-0 flex-1">
                  <span className="block font-medium [overflow-wrap:anywhere]">
                    {c.result.state === 'need' && c.result.missing ? <span className="tabular-nums">{amountText(c.result.missing)} </span> : null}
                    {c.name}
                  </span>
                  <span className="block text-sm text-muted-foreground [overflow-wrap:anywhere]">{t('recipes.week.shop.for', { titles: c.dishes.join(', ') })}</span>
                  <span className={cn('block text-sm [overflow-wrap:anywhere]', c.result.state === 'ask' ? 'font-medium text-prio-orange' : 'text-muted-foreground')}>
                    {reason(c, { extra: false, skipped: false })}
                  </span>
                </span>
              </label>
            </li>
          ))}
        </ul>
      ) : null}
      {rest ? <p className="px-1 text-[15px] text-muted-foreground">{t(rest === 1 ? 'recipes.week.shop.rest.one' : 'recipes.week.shop.rest.many', { count: rest })}</p> : null}
      {count && kitchen.lists.length > 1 ? (
        <div className="flex items-center gap-3">
          <Label htmlFor={listFieldId} className="text-[15px]">
            {t('recipes.shop.list')}
          </Label>
          <select id={listFieldId} value={listId ?? ''} onChange={(e) => setChosenList(e.target.value)} className={selectClass}>
            {kitchen.lists.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
        </div>
      ) : null}
      <Button size="lg" disabled={busy || (settled && !count)} onClick={() => void shop()} className="h-auto min-h-12 whitespace-normal">
        {count ? <ShoppingCart aria-hidden /> : null}
        {count
          ? t(count === 1 ? 'recipes.shop.one' : 'recipes.shop.many', { count })
          : t(settled ? 'recipes.shop.settled' : 'recipes.week.shop.settle')}
      </Button>
    </div>
  );
}
