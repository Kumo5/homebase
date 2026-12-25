import { useId } from 'react';
import { ShoppingCart, X } from 'lucide-react';
import { setItemStaple } from '@/shared/catalog/repository';
import { t } from '@/shared/i18n';
import { useData } from '@/shared/sync/DataProvider';
import { Button } from '@/shared/ui/button';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/shared/ui/sheet';
import { Switch } from '@/shared/ui/switch';
import { amountText } from '../data/amounts';
import { showError } from '../data/hooks';
import type { ItemCheck } from '../data/kitchen';
import { amountsText, servingsText } from './describe';

/** Die Rechnung hinter einer Zutat, dazu „Haben wir immer da“ und „Diesmal nicht kaufen“ */
export function IngredientInfo({
  check,
  servings,
  skipped,
  onSkip,
  onClose,
}: {
  check: ItemCheck | null;
  servings: number;
  skipped: boolean;
  onSkip: (skip: boolean) => void;
  onClose: () => void;
}) {
  return (
    <Sheet open={check !== null} onOpenChange={(open) => !open && onClose()}>
      <SheetContent
        side="bottom"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          (event.currentTarget as HTMLElement | null)?.focus();
        }}
        className="mx-auto max-h-[92dvh] w-full max-w-lg overflow-y-auto sm:rounded-b-none"
      >
        {check ? <Body check={check} servings={servings} skipped={skipped} onSkip={onSkip} onClose={onClose} /> : null}
      </SheetContent>
    </Sheet>
  );
}

function Body({ check, servings, skipped, onSkip, onClose }: { check: ItemCheck; servings: number; skipped: boolean; onSkip: (skip: boolean) => void; onClose: () => void }) {
  const { db, canWrite } = useData();
  const id = useId();
  const { result } = check;
  const or = (text: string, otherwise: string) => text || otherwise;
  const lines: [string, string][] = [
    [t('recipes.info.need', { servings: servingsText(servings) }), or(amountsText(check.need), t('recipes.info.noAmount'))],
    [t('recipes.info.stock'), check.stock.length ? or(amountsText(check.stock), t('recipes.info.yes')) : t('recipes.info.nothing')],
    ...(check.expired.length ? [[t('recipes.info.expired'), or(amountsText(check.expired), t('recipes.info.yes'))] as [string, string]] : []),
    ...check.others.map((o): [string, string] => [t('recipes.info.for', { title: o.title }), amountsText(o.amounts)]),
    [t('recipes.info.listed'), check.listed.length ? or(amountsText(check.listed), t('recipes.info.yes')) : t('recipes.info.nothing')],
  ];
  if (result.state !== 'staple') {
    const missing = result.missing ? amountText(result.missing) : null;
    lines.push([
      t('recipes.info.missing'),
      result.state === 'have' ? t('recipes.info.nothing') : result.state === 'ask' ? (missing ? `${missing}, ${t('recipes.info.ask')}` : t('recipes.info.ask')) : (missing ?? check.name),
    ]);
  }

  return (
    <>
      <SheetHeader>
        <SheetTitle className="pr-10 [overflow-wrap:anywhere]">{check.name}</SheetTitle>
        <SheetDescription>{t('recipes.info.about')}</SheetDescription>
      </SheetHeader>
      <div className="flex flex-col gap-4 px-4 pb-[calc(env(safe-area-inset-bottom)+1rem)]">
        <dl className="rounded-2xl border border-border bg-card px-4 py-1">
          {lines.map(([label, value], index) => (
            <div key={index} className="flex items-baseline justify-between gap-4 border-border py-2.5 not-first:border-t last:font-semibold">
              <dt className="min-w-0 text-muted-foreground [overflow-wrap:anywhere]">{label}</dt>
              <dd className="max-w-[60%] text-right [overflow-wrap:anywhere]">{value}</dd>
            </div>
          ))}
        </dl>
        {canWrite ? (
          <div className="flex items-center gap-3">
            <label htmlFor={id} className="min-w-0 flex-1">
              <span className="block font-medium">{t('recipes.info.staple')}</span>
              <span className="block text-sm text-muted-foreground">{t('recipes.info.stapleHint')}</span>
            </label>
            <Switch
              id={id}
              checked={result.state === 'staple'}
              onCheckedChange={(on) => void setItemStaple(db, check.itemId, on).catch((e: unknown) => showError(e, 'Immer da'))}
            />
          </div>
        ) : null}
        <div className="flex flex-wrap justify-end gap-2">
          {canWrite && result.state === 'need' ? (
            <Button
              variant="outline"
              onClick={() => {
                onSkip(!skipped);
                onClose();
              }}
            >
              {skipped ? <ShoppingCart aria-hidden /> : <X aria-hidden />}
              {t(skipped ? 'recipes.info.unskip' : 'recipes.info.skip')}
            </Button>
          ) : null}
          <Button onClick={onClose}>{t('common.done')}</Button>
        </div>
      </div>
    </>
  );
}
