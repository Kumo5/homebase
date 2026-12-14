import type { ReactNode } from 'react';
import { Check, Store } from 'lucide-react';
import type { StoreRow } from '@/shared/catalog/tables';
import { t } from '@/shared/i18n';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import { toggleSelection, type EntryFilter } from '../data/filter';
import type { PriorityRow } from '../data/tables';
import { colorClasses, priorityIcon } from './priorityStyle';

const chipBase =
  'inline-flex h-11 shrink-0 items-center gap-1.5 rounded-full border px-4 text-[15px] font-medium transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none';

function Chip({
  active,
  onClick,
  children,
  className,
}: {
  active: boolean;
  onClick: () => void;
  children: ReactNode;
  className?: string;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        chipBase,
        active ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card hover:bg-muted',
        className,
      )}
    >
      {active ? <Check aria-hidden className="size-4" /> : null}
      {children}
    </button>
  );
}

/**
 * Filter-Chips: „Alle“ + je Priorität (nur im Einkaufsmodus) und „Alle Geschäfte“ + je Geschäft.
 * Mehrfachauswahl; „Alle“ hebt die Auswahl auf. Ohne Geschäfte erscheint die Geschäfts-Zeile nicht.
 * Die Zeilen scrollen waagrecht, damit auf 360 px nichts umbricht oder abgeschnitten wird.
 */
export function FilterBar({
  filter,
  onChange,
  priorities,
  stores,
}: {
  filter: EntryFilter;
  onChange: (next: EntryFilter) => void;
  /** weglassen = kein Prioritätsfilter (Listenansicht) */
  priorities?: readonly PriorityRow[];
  stores: readonly StoreRow[];
}) {
  const priorityIds = new Set((priorities ?? []).map((p) => p.id));
  const storeIds = new Set(stores.map((s) => s.id));
  const chosenPriorities = (filter.priorities ?? []).filter((id) => priorityIds.has(id));
  const chosenStores = (filter.stores ?? []).filter((id) => storeIds.has(id));
  if (!priorities?.length && !stores.length) return null;

  return (
    <div className="flex flex-col gap-2">
      {priorities?.length ? (
        <div role="group" aria-label={t('shopping.filter.priority')} className="-mx-4 scrollbar-none flex gap-2 overflow-x-auto px-4 pb-1 md:mx-0 md:flex-wrap md:px-0">
          <Chip active={chosenPriorities.length === 0} onClick={() => onChange({ ...filter, priorities: null })}>
            {t('shopping.filter.all')}
          </Chip>
          {priorities.map((p) => {
            const Icon = priorityIcon(p.icon);
            const active = chosenPriorities.includes(p.id);
            return (
              <Chip
                key={p.id}
                active={active}
                onClick={() => onChange({ ...filter, priorities: toggleSelection(chosenPriorities, p.id) })}
              >
                {active ? null : <Icon aria-hidden className={cn('size-4', colorClasses(p.color).text)} />}
                {p.name}
              </Chip>
            );
          })}
        </div>
      ) : null}
      {stores.length ? (
        <div role="group" aria-label={t('shopping.filter.store')} className="-mx-4 scrollbar-none flex gap-2 overflow-x-auto px-4 pb-1 md:mx-0 md:flex-wrap md:px-0">
          <Chip active={chosenStores.length === 0} onClick={() => onChange({ ...filter, stores: null })}>
            {t('shopping.filter.allStores')}
          </Chip>
          {stores.map((s) => {
            const active = chosenStores.includes(s.id);
            return (
              <Chip key={s.id} active={active} onClick={() => onChange({ ...filter, stores: toggleSelection(chosenStores, s.id) })}>
                {active ? null : <Store aria-hidden className="size-4 text-muted-foreground" />}
                {s.name}
              </Chip>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

/** „3 Einträge sind ausgeblendet. [Alle zeigen]“ */
export function HiddenHint({ hidden, onReset }: { hidden: number; onReset: () => void }) {
  if (hidden <= 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl bg-muted px-4 py-2" role="status">
      <p className="flex-1 basis-48 text-sm text-muted-foreground">
        {hidden === 1 ? t('shopping.filter.hidden.one') : t('shopping.filter.hidden.many', { count: hidden })}
      </p>
      <Button variant="ghost" className="-mr-2" onClick={onReset}>
        {t('shopping.filter.reset')}
      </Button>
    </div>
  );
}
