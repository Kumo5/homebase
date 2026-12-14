import { useEffect, useState } from 'react';
import { SortableContext, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { ArrowLeft, Pencil, Plus } from 'lucide-react';
import { categoryIcon } from '@/shared/catalog/icons';
import type { CategoryRow } from '@/shared/catalog/tables';
import { t } from '@/shared/i18n';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import { PageHeader } from '@/shared/ui/page-header';
import { DragHandle, moveKey, SortableRoot, useSortableRow } from '@/shared/ui/sortable';

/**
 * Kategorien verwalten (Ansicht `?ansicht=kategorien`): Reihenfolge per Griff, antippen = bearbeiten,
 * „Neue Kategorie“. Gilt für alle Listen des Haushalts.
 */
export function CategoryManager({
  categories,
  onBack,
  onNew,
  onEdit,
  onReorder,
}: {
  categories: readonly CategoryRow[];
  onBack: () => void;
  onNew: () => void;
  onEdit: (category: CategoryRow) => void;
  onReorder: (ids: string[]) => void;
}) {
  const [order, setOrder] = useState(categories);
  useEffect(() => setOrder(categories), [categories]);

  function handleMove(_scope: string, activeKey: string, overKey: string) {
    const ids = moveKey(
      order.map((c) => c.id),
      activeKey,
      overKey,
    );
    const byId = new Map(order.map((c) => [c.id, c]));
    setOrder(ids.map((id) => byId.get(id)!));
    onReorder(ids);
  }

  return (
    <div className="max-w-2xl">
      <Button variant="ghost" className="-ml-3 mb-2 text-muted-foreground" onClick={onBack}>
        <ArrowLeft />
        {t('shopping.categories.back')}
      </Button>
      <PageHeader
        title={t('shopping.categories.title')}
        actions={
          <Button onClick={onNew}>
            <Plus />
            {t('shopping.categories.new')}
          </Button>
        }
      />
      <p className="pb-4 text-muted-foreground">{t('shopping.categories.hint')}</p>
      <SortableRoot onMove={handleMove}>
        <ul className="rounded-2xl border border-border bg-card">
          <SortableContext items={order.map((c) => `c:${c.id}`)} strategy={verticalListSortingStrategy}>
            {order.map((category) => (
              <CategoryRowItem key={category.id} category={category} onEdit={onEdit} />
            ))}
          </SortableContext>
        </ul>
      </SortableRoot>
    </div>
  );
}

function CategoryRowItem({ category, onEdit }: { category: CategoryRow; onEdit: (c: CategoryRow) => void }) {
  const row = useSortableRow(`c:${category.id}`, category.name);
  const Icon = categoryIcon(category.icon);
  return (
    <li
      ref={row.setNodeRef}
      style={row.style}
      className={cn(
        'flex min-h-14 items-center gap-1 border-b border-border bg-card pr-1 first:rounded-t-2xl last:rounded-b-2xl last:border-b-0',
        row.isDragging && 'rounded-xl shadow-lg',
      )}
    >
      <button
        type="button"
        onClick={() => onEdit(category)}
        aria-label={t('shopping.categories.edit', { name: category.name })}
        className="flex min-h-14 min-w-0 flex-1 items-center gap-3 rounded-lg py-2 pl-4 text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-mod-shopping/12 text-mod-shopping">
          <Icon aria-hidden className="size-5" />
        </span>
        <span className="min-w-0 flex-1 break-words">{category.name}</span>
        <Pencil aria-hidden className="size-4 shrink-0 text-muted-foreground" />
      </button>
      <DragHandle {...row.handleProps} />
    </li>
  );
}
