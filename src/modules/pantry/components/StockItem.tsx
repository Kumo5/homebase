import { Minus, ShoppingCart } from 'lucide-react';
import { formatQuantity } from '@/shared/catalog/units';
import { ImageZoomButton } from '@/shared/files/ImageZoomButton';
import { t } from '@/shared/i18n';
import { Checkbox } from '@/shared/ui/checkbox';
import { cn } from '@/shared/lib/utils';
import { canTakeOne } from '../data/repository';
import type { StockView } from '../data/views';
import { ExpiryBadge } from './pantryStyle';

/**
 * Eine Zeile im Vorrat: Foto (eigener Knopf, vergrößert), Name mit Menge, Ablaufdatum und Notiz
 * (antippen = bearbeiten), rechts „−1“ zum schnellen Verbrauchen.
 * Abgelaufenes bekommt links einen roten, bald Ablaufendes einen orangen Rand.
 */
export type StockSelection = { selected: ReadonlySet<string>; onSelect: (view: StockView) => void };

export function StockItem({
  view,
  today,
  onEdit,
  onTakeOne,
  onBuyAgain,
  selection,
  showLocation,
}: {
  view: StockView;
  today: string;
  onEdit: (view: StockView) => void;
  onTakeOne: (view: StockView) => void;
  onBuyAgain: (view: StockView) => void;
  /** Auswahlmodus (4c): Zeile wird ein Häkchen */
  selection?: StockSelection;
  /** Lagerort zusätzlich anzeigen (wenn nach Kategorie gruppiert) */
  showLocation?: string | null;
}) {
  const amount = formatQuantity(view.quantity, view.unit);
  const edge = cn(
    'border-l-4 border-transparent',
    view.state === 'expired' && 'border-l-prio-rot',
    view.state === 'soon' && 'border-l-prio-orange',
  );
  const details =
    view.expires_on || view.note || showLocation ? (
      <span className="flex flex-wrap gap-x-3 gap-y-0.5 text-sm text-muted-foreground">
        {view.expires_on ? <ExpiryBadge expiresOn={view.expires_on} state={view.state} today={today} /> : null}
        {showLocation ? <span className="break-words">{showLocation}</span> : null}
        {view.note ? <span className="break-words">{view.note}</span> : null}
      </span>
    ) : null;

  if (selection) {
    const selected = selection.selected.has(view.id);
    return (
      <li className={edge}>
        <label className={cn('flex min-h-14 cursor-pointer items-center gap-3 py-2 pr-4 pl-3 transition-colors', selected && 'bg-primary/8')}>
          <Checkbox
            checked={selected}
            onCheckedChange={() => selection.onSelect(view)}
            aria-label={t('pantry.select.toggle', { name: view.name })}
            className="rounded-full data-checked:border-primary data-checked:bg-primary data-checked:text-primary-foreground"
          />
          <span className="min-w-0 flex-1">
            <span className="block break-words">{view.name}</span>
            {details}
          </span>
          {amount ? <span className="shrink-0 text-[15px] font-medium tabular-nums">{amount}</span> : null}
        </label>
      </li>
    );
  }

  return (
    <li
      className={cn('flex items-center', edge)}
    >
      {view.imagePath ? <ImageZoomButton path={view.imagePath} name={view.name} className="ml-1" /> : null}
      <button
        type="button"
        onClick={() => onEdit(view)}
        className={cn(
          'flex min-h-14 min-w-0 flex-1 items-center gap-3 py-2 pr-2 text-left transition-colors hover:bg-muted focus-visible:bg-muted focus-visible:outline-none',
          view.imagePath ? 'pl-2' : 'pl-3',
        )}
      >
        <span className="min-w-0 flex-1">
          <span className="block break-words">
            {view.name}
            <span className="sr-only">, {t('pantry.stock.editHint')}</span>
          </span>
          {details}
        </span>
        {amount ? <span className="shrink-0 text-[15px] font-medium tabular-nums">{amount}</span> : null}
      </button>
      <button
        type="button"
        onClick={() => onBuyAgain(view)}
        aria-label={t('pantry.stock.buyAgain', { name: view.name })}
        title={t('pantry.buyAgain.short')}
        className="flex size-11 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
      >
        <ShoppingCart aria-hidden className="size-5" />
      </button>
      {canTakeOne(view) ? (
        <button
          type="button"
          onClick={() => onTakeOne(view)}
          aria-label={t('pantry.stock.takeOne', { name: view.name })}
          className="mr-1 flex size-11 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
        >
          <Minus aria-hidden className="size-5" />
        </button>
      ) : (
        <span aria-hidden className="mr-1 size-11 shrink-0" />
      )}
    </li>
  );
}
