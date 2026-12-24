import type { ReactNode } from 'react';
import { Check, MapPinOff, ShoppingCart, Tag } from 'lucide-react';
import { t } from '@/shared/i18n';
import { cn } from '@/shared/lib/utils';
import type { LocationRow } from '../data/tables';
import type { BelowView, StockGroup, StockView } from '../data/views';
import { locationIcon } from './pantryStyle';
import { StockItem, type StockSelection } from './StockItem';

type RowHandlers = {
  today: string;
  onEdit: (view: StockView) => void;
  onTakeOne: (view: StockView) => void;
  onBuyAgain: (view: StockView) => void;
  selection?: StockSelection;
  /** Lagerorte mit Schneeflocke: dort steht „eingefroren am …“ in der Zeile */
  freezerIds?: ReadonlySet<string>;
};

/**
 * Eine Gruppe von Posten: Lagerort oder Kategorie mit Überschrift. `hideHeading`: in einem einzelnen Lagerort
 * (die Seite zeigt den Namen schon oben) nur die Liste. `locations`: bei Kategorie-Gruppen den Lagerort je Zeile
 * mit anzeigen (nur in der Ansicht „Alle“).
 */
export function StockGroupSection({
  group,
  hideHeading,
  locations,
  freezerIds,
  ...handlers
}: RowHandlers & { group: StockGroup; hideHeading?: boolean; locations?: readonly LocationRow[] }) {
  const Icon = group.kind === 'category' ? Tag : group.location ? locationIcon(group.location.icon) : MapPinOff;
  const title =
    group.kind === 'category'
      ? (group.category?.name ?? t('catalog.category.none'))
      : (group.location?.name ?? t('pantry.location.none'));
  const headingId = `vorrat-${group.key}`;
  const locationName = (view: StockView) =>
    locations ? (locations.find((l) => l.id === view.location_id)?.name ?? t('pantry.location.none')) : null;
  const list = (
    <ul data-motion-card className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">
      {group.rows.map((view) => (
        <StockItem
          key={view.id}
          view={view}
          showLocation={locationName(view)}
          frozen={Boolean(view.location_id && freezerIds?.has(view.location_id))}
          {...handlers}
        />
      ))}
    </ul>
  );
  if (hideHeading) return list;
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-2">
      <h2 id={headingId} className="flex items-center gap-2 px-1 text-sm font-semibold text-muted-foreground">
        <Icon aria-hidden className="size-4 text-mod-pantry" />
        {title}
      </h2>
      {list}
    </section>
  );
}

/** Filter „Nachkaufen“: Artikel unter Mindestbestand, antippen = Mindestbestand bearbeiten */
export function BelowSection({
  rows,
  onEdit,
  onBuyAgain,
}: {
  rows: BelowView[];
  onEdit: (row: BelowView) => void;
  onBuyAgain: (row: BelowView) => void;
}) {
  if (!rows.length) {
    return (
      <p className="rounded-xl bg-muted px-4 py-3 text-muted-foreground" role="status">
        {t('pantry.filter.nothingBelow')}
      </p>
    );
  }
  return (
    <section aria-labelledby="vorrat-nachkaufen" className="flex flex-col gap-2">
      <h2 id="vorrat-nachkaufen" className="flex items-center gap-2 px-1 text-sm font-semibold text-muted-foreground">
        <ShoppingCart aria-hidden className="size-4 text-mod-pantry" />
        {t('pantry.filter.restockTitle')}
      </h2>
      <ul data-motion-card className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">
        {rows.map((row) => (
          <li key={row.itemId} data-motion={row.itemId} className="flex items-center">
            <button
              type="button"
              onClick={() => onEdit(row)}
              className="flex min-h-14 min-w-0 flex-1 items-center gap-3 py-2 pr-2 pl-3 text-left transition-colors hover:bg-muted focus-visible:bg-muted focus-visible:outline-none"
            >
              <span className="min-w-0 flex-1">
                <span className="block break-words">
                  {row.name}
                  <span className="sr-only">, {t('pantry.minimum.editHint')}</span>
                </span>
                <span className="block text-sm text-muted-foreground">{t('pantry.minimum.counted', { have: row.have, need: row.need })}</span>
              </span>
            </button>
            <button
              type="button"
              onClick={() => onBuyAgain(row)}
              aria-label={t('pantry.stock.buyAgain', { name: row.name })}
              className="mr-1 flex size-11 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
            >
              <ShoppingCart aria-hidden className="size-5" />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        'inline-flex h-11 shrink-0 items-center gap-1.5 rounded-full border px-4 text-[15px] font-medium transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none',
        active ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card hover:bg-muted',
      )}
    >
      {active ? <Check aria-hidden className="size-4" /> : null}
      {children}
    </button>
  );
}
