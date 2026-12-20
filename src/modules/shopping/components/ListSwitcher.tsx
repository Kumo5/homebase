import { Plus } from 'lucide-react';
import { t } from '@/shared/i18n';
import { cn } from '@/shared/lib/utils';
import type { ShoppingListRow } from '../data/tables';

/**
 * Listen wechseln auf dem PC (ab 1024 px): senkrechte Spalte links neben den Einträgen (docs/DESIGN.md, Layout).
 * Handy/Tablet nutzen stattdessen die Übersicht als Blatt (ListOverview.tsx).
 * „Bearbeiten“ öffnet dieselbe Übersicht mit Auswahl (mehrere Listen löschen).
 */
export function ListSwitcher({
  lists,
  activeId,
  openCounts,
  onSelect,
  onNew,
  onManage,
}: {
  lists: readonly ShoppingListRow[];
  activeId: string | null;
  openCounts: ReadonlyMap<string, number>;
  onSelect: (id: string) => void;
  /** fehlt für Gäste (nur ansehen, Phase 7b): dann kein Knopf */
  onNew?: () => void;
  onManage?: () => void;
}) {
  return (
    <nav aria-label={t('shopping.lists')} className="hidden lg:block">
      <div className="flex items-center justify-between gap-2 pb-2 pl-1">
        <h2 className="text-sm font-semibold text-muted-foreground">{t('shopping.lists')}</h2>
        {onManage ? (
          <button
            type="button"
            onClick={onManage}
            className="min-h-11 rounded-lg px-2 text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
          >
            {t('shopping.lists.edit')}
          </button>
        ) : null}
      </div>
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
        {onNew ? (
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
        ) : null}
      </ul>
    </nav>
  );
}
