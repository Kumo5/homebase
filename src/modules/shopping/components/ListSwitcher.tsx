import { Plus } from 'lucide-react';
import { t } from '@/shared/i18n';
import { cn } from '@/shared/lib/utils';
import type { ShoppingListRow } from '../data/tables';

/**
 * Listen wechseln. Handy/Tablet: Chips in einer waagerecht scrollbaren Reihe.
 * PC (ab 1024 px): senkrechte Spalte links neben den Einträgen (docs/DESIGN.md, Layout).
 */
export function ListSwitcher({
  lists,
  activeId,
  openCounts,
  onSelect,
  onNew,
}: {
  lists: readonly ShoppingListRow[];
  activeId: string | null;
  openCounts: ReadonlyMap<string, number>;
  onSelect: (id: string) => void;
  onNew: () => void;
}) {
  return (
    // Handy: rechts Platz lassen für das Sync-Symbol oben rechts (AppShell), sonst überdeckt es die Chips
    <nav aria-label={t('shopping.lists')} className="mr-10 -ml-4 md:-mx-4 lg:mx-0">
      <h2 className="hidden px-1 pb-2 text-sm font-semibold text-muted-foreground lg:block">{t('shopping.lists')}</h2>
      <ul className="flex gap-2 overflow-x-auto pr-1 pl-4 pb-1 md:px-4 [scrollbar-width:none] lg:flex-col lg:gap-1 lg:overflow-visible lg:px-0">
        {lists.map((list) => {
          const active = list.id === activeId;
          const count = openCounts.get(list.id) ?? 0;
          return (
            <li key={list.id} className="shrink-0">
              <button
                type="button"
                onClick={() => onSelect(list.id)}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'inline-flex h-11 max-w-[16rem] items-center gap-2 rounded-full border px-4 text-[15px] font-medium transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none',
                  'lg:flex lg:w-full lg:max-w-none lg:justify-between lg:rounded-lg lg:border-transparent',
                  active
                    ? 'border-mod-shopping bg-mod-shopping/12 text-foreground lg:bg-mod-shopping/12'
                    : 'border-border bg-card hover:bg-muted lg:bg-transparent',
                )}
              >
                <span className="truncate">{list.name}</span>
                {count > 0 ? (
                  <span
                    className={cn('text-sm tabular-nums', active ? 'font-semibold text-mod-shopping' : 'text-muted-foreground')}
                    aria-label={t('shopping.list.openCount', { count })}
                  >
                    {count}
                  </span>
                ) : null}
              </button>
            </li>
          );
        })}
        <li className="shrink-0">
          <button
            type="button"
            onClick={onNew}
            className="inline-flex h-11 items-center gap-1.5 rounded-full border border-dashed border-border px-4 text-[15px] font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none lg:flex lg:w-full lg:rounded-lg"
          >
            <Plus aria-hidden className="size-4" />
            {t('shopping.list.new')}
          </button>
        </li>
      </ul>
    </nav>
  );
}
