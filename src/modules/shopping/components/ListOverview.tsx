import { useState } from 'react';
import { Check, ChevronDown, ListChecks, Plus, Trash2 } from 'lucide-react';
import { t } from '@/shared/i18n';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import { Checkbox } from '@/shared/ui/checkbox';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/shared/ui/sheet';
import type { ShoppingListRow } from '../data/tables';

/**
 * Handy/Tablet: Knopf mit dem Namen der geöffneten Liste. Er öffnet die Übersicht aller Listen
 * (ersetzt die waagerecht scrollende Chip-Reihe, Wunsch aus dem 3a-Test).
 */
export function ListPickerButton({
  list,
  total,
  onOpen,
}: {
  list: ShoppingListRow;
  total: number;
  onOpen: () => void;
}) {
  return (
    // rechts Platz für das Sync-Symbol oben rechts (AppShell)
    <div className="mr-10 lg:hidden">
      <button
        type="button"
        onClick={onOpen}
        aria-label={t('shopping.lists.open', { name: list.name, count: total })}
        className="flex min-h-11 max-w-full items-center gap-2 rounded-full border border-border bg-card py-1.5 pr-3 pl-4 text-[15px] font-medium transition-colors hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
      >
        <span className="truncate">{t('shopping.lists.all')}</span>
        <span className="shrink-0 rounded-full bg-mod-shopping/12 px-2 text-sm font-semibold text-mod-shopping tabular-nums">
          {total}
        </span>
        <ChevronDown aria-hidden className="size-4 shrink-0 text-muted-foreground" />
      </button>
    </div>
  );
}

/**
 * Blatt „Alle Listen“: antippen = wechseln. „Auswählen“ → mehrere Listen markieren und gemeinsam löschen
 * (mit „Rückgängig“ im Hinweis danach).
 */
export function ListOverviewSheet({
  open,
  startInSelect,
  lists,
  activeId,
  openCounts,
  onOpenChange,
  onSelectList,
  onNew,
  onDelete,
}: {
  open: boolean;
  startInSelect: boolean;
  lists: readonly ShoppingListRow[];
  activeId: string | null;
  openCounts: ReadonlyMap<string, number>;
  onOpenChange: (open: boolean) => void;
  onSelectList: (id: string) => void;
  /** fehlt für Gäste (nur ansehen, Phase 7b): dann kein Knopf */
  onNew?: () => void;
  onDelete?: (ids: string[]) => void;
}) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="bottom"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          (event.currentTarget as HTMLElement | null)?.focus();
        }}
        className="mx-auto max-h-[85dvh] w-full max-w-lg overflow-y-auto sm:rounded-b-none"
      >
        {open ? (
          <Overview
            key={String(startInSelect)}
            startInSelect={startInSelect}
            lists={lists}
            activeId={activeId}
            openCounts={openCounts}
            onSelectList={onSelectList}
            onNew={onNew}
            onDelete={onDelete}
          />
        ) : null}
      </SheetContent>
    </Sheet>
  );
}

function Overview({
  startInSelect,
  lists,
  activeId,
  openCounts,
  onSelectList,
  onNew,
  onDelete,
}: {
  startInSelect: boolean;
  lists: readonly ShoppingListRow[];
  activeId: string | null;
  openCounts: ReadonlyMap<string, number>;
  onSelectList: (id: string) => void;
  onNew?: () => void;
  onDelete?: (ids: string[]) => void;
}) {
  const [selecting, setSelecting] = useState(startInSelect);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());

  function toggle(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  return (
    <div className="flex flex-col gap-4 px-4 pb-4">
      <SheetHeader className="flex-row items-center justify-between gap-3 px-0 pb-0">
        <div className="min-w-0">
          <SheetTitle className="text-[19px] font-semibold">{t('shopping.lists.all')}</SheetTitle>
          <SheetDescription className={cn(!selecting && 'sr-only')}>
            {selecting ? t('shopping.lists.selectHint') : t('shopping.lists.count', { count: lists.length })}
          </SheetDescription>
        </div>
      </SheetHeader>

      <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">
        {lists.map((list) => {
          const count = openCounts.get(list.id) ?? 0;
          const active = list.id === activeId;
          if (selecting) {
            const isSelected = selected.has(list.id);
            return (
              <li key={list.id}>
                <label
                  className={cn(
                    'flex min-h-12 cursor-pointer items-center gap-3 px-4 py-2 transition-colors',
                    isSelected && 'bg-primary/8',
                  )}
                >
                  <Checkbox
                    checked={isSelected}
                    onCheckedChange={() => toggle(list.id)}
                    aria-label={t('shopping.lists.selectList', { name: list.name })}
                    className="rounded-full data-checked:border-primary data-checked:bg-primary data-checked:text-primary-foreground"
                  />
                  <span className="min-w-0 flex-1 break-words">{list.name}</span>
                  {count ? <span className="shrink-0 text-sm text-muted-foreground tabular-nums">{count}</span> : null}
                </label>
              </li>
            );
          }
          return (
            <li key={list.id}>
              <button
                type="button"
                onClick={() => onSelectList(list.id)}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'flex min-h-12 w-full items-center gap-3 px-4 py-2 text-left transition-colors hover:bg-muted focus-visible:bg-muted focus-visible:outline-none',
                  active && 'bg-mod-shopping/12',
                )}
              >
                <span className={cn('min-w-0 flex-1 break-words', active && 'font-semibold')}>{list.name}</span>
                {count ? (
                  <span
                    className={cn('shrink-0 text-sm tabular-nums', active ? 'font-semibold text-mod-shopping' : 'text-muted-foreground')}
                    aria-label={t('shopping.list.openCount', { count })}
                  >
                    {count}
                  </span>
                ) : null}
                {active ? (
                  <Check aria-label={t('shopping.lists.active')} className="size-4 shrink-0 text-mod-shopping" />
                ) : null}
              </button>
            </li>
          );
        })}
      </ul>

      {!onNew || !onDelete ? null : selecting ? (
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-between">
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setSelecting(false);
              setSelected(new Set());
            }}
          >
            {t('common.cancel')}
          </Button>
          <Button type="button" variant="destructive" disabled={selected.size === 0} onClick={() => onDelete([...selected])}>
            <Trash2 />
            {t('shopping.lists.deleteSelected', { count: selected.size })}
          </Button>
        </div>
      ) : (
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-between">
          <Button type="button" variant="outline" onClick={() => setSelecting(true)}>
            <ListChecks />
            {t('shopping.lists.select')}
          </Button>
          <Button type="button" onClick={onNew}>
            <Plus />
            {t('shopping.list.new')}
          </Button>
        </div>
      )}
    </div>
  );
}
