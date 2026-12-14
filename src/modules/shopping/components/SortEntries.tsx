import { useEffect, useState, type ReactNode } from 'react';
import { SortableContext, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { categoryIcon } from '@/shared/catalog/icons';
import { formatQuantity } from '@/shared/catalog/units';
import { t } from '@/shared/i18n';
import { cn } from '@/shared/lib/utils';
import { DragHandle, moveKey, SortableRoot, useSortableRow } from '@/shared/ui/sortable';
import type { EntryGroup, EntryView } from '../data/grouping';

/**
 * „Reihenfolge ändern“: Kategorien (am Griff der Überschrift) und Artikel innerhalb ihrer Kategorie
 * (am Griff der Zeile) verschieben. Die Reihenfolge gilt für alle Listen des Haushalts.
 * „Ohne Kategorie“ bleibt immer am Ende und lässt sich als Gruppe nicht verschieben.
 *
 * Die neue Reihenfolge wird sofort angezeigt (lokaler Zustand) und gespeichert; sobald die gespeicherten
 * Daten zurückkommen, gelten wieder diese.
 */
export function SortEntries({
  groups,
  onMoveCategory,
  onMoveItems,
}: {
  groups: EntryGroup[];
  onMoveCategory: (shownCategoryIds: string[]) => void;
  onMoveItems: (categoryId: string | null, shownItemIds: string[]) => void;
}) {
  const [order, setOrder] = useState(groups);
  useEffect(() => setOrder(groups), [groups]);

  const sortableGroups = order.filter((g) => g.category);
  const fixedGroups = order.filter((g) => !g.category);

  function handleMove(scope: string, activeKey: string, overKey: string) {
    if (scope === 'g') {
      const keys = moveKey(
        sortableGroups.map((g) => g.key),
        activeKey,
        overKey,
      );
      const byKey = new Map(order.map((g) => [g.key, g]));
      setOrder([...keys.map((k) => byKey.get(k)!), ...fixedGroups]);
      onMoveCategory(keys);
      return;
    }
    const groupKey = scope.slice(2); // „e:<gruppe>“
    const group = order.find((g) => g.key === groupKey);
    if (!group) return;
    const ids = moveKey(
      group.entries.map((e) => e.id),
      activeKey,
      overKey,
    );
    const byId = new Map(group.entries.map((e) => [e.id, e]));
    const entries = ids.map((id) => byId.get(id)!);
    setOrder(order.map((g) => (g.key === groupKey ? { ...g, entries } : g)));
    onMoveItems(group.category?.id ?? null, entries.map((e) => e.item_id));
  }

  if (!order.length) return <p className="text-muted-foreground">{t('shopping.sort.empty')}</p>;

  return (
    <SortableRoot onMove={handleMove}>
      <div className="flex flex-col gap-5">
        <SortableContext items={sortableGroups.map((g) => `g:${g.key}`)} strategy={verticalListSortingStrategy}>
          {sortableGroups.map((group) => (
            <SortableGroup key={group.key} group={group} />
          ))}
        </SortableContext>
        {fixedGroups.map((group) => (
          <GroupBody key={group.key} group={group} />
        ))}
      </div>
    </SortableRoot>
  );
}

function SortableGroup({ group }: { group: EntryGroup }) {
  const name = group.category?.name ?? t('catalog.category.none');
  const row = useSortableRow(`g:${group.key}`, name);
  return (
    <section
      ref={row.setNodeRef}
      style={row.style}
      aria-label={name}
      className={cn(row.isDragging && 'rounded-2xl opacity-90 shadow-lg')}
    >
      <GroupBody group={group} handle={<DragHandle {...row.handleProps} className="-my-2" />} />
    </section>
  );
}

function GroupBody({ group, handle }: { group: EntryGroup; handle?: ReactNode }) {
  const name = group.category?.name ?? t('catalog.category.none');
  const Icon = categoryIcon(group.category?.icon);
  return (
    <div>
      <h3 className="flex min-h-11 items-center gap-2 pb-1 pl-1 text-sm font-semibold text-muted-foreground">
        <Icon aria-hidden className="size-4 text-mod-shopping" strokeWidth={2} />
        <span className="min-w-0 flex-1 break-words">{name}</span>
        {handle}
      </h3>
      <ul className="divide-y divide-border rounded-2xl border border-border bg-card">
        <SortableContext items={group.entries.map((e) => `e:${group.key}:${e.id}`)} strategy={verticalListSortingStrategy}>
          {group.entries.map((entry) => (
            <SortableEntry key={entry.id} groupKey={group.key} entry={entry} />
          ))}
        </SortableContext>
      </ul>
    </div>
  );
}

function SortableEntry({ groupKey, entry }: { groupKey: string; entry: EntryView }) {
  const row = useSortableRow(`e:${groupKey}:${entry.id}`, entry.name);
  const quantity = formatQuantity(entry.quantity, entry.unit);
  return (
    <li
      ref={row.setNodeRef}
      style={row.style}
      className={cn('flex min-h-12 items-center gap-3 bg-card py-0.5 pr-1 pl-4 first:rounded-t-2xl last:rounded-b-2xl', row.isDragging && 'rounded-xl shadow-lg')}
    >
      <span className="min-w-0 flex-1 break-words">{entry.name}</span>
      {quantity ? <span className="shrink-0 text-sm font-medium text-muted-foreground tabular-nums">{quantity}</span> : null}
      <DragHandle {...row.handleProps} />
    </li>
  );
}
