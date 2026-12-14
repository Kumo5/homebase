import { useMemo } from 'react';
import { categoryIcon } from '@/shared/catalog/icons';
import type { CategoryRow } from '@/shared/catalog/tables';
import { t } from '@/shared/i18n';
import { SortableManager } from './SortableManager';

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
  const rows = useMemo(
    () =>
      categories.map((category) => {
        const Icon = categoryIcon(category.icon);
        return {
          id: category.id,
          name: category.name,
          editLabel: t('shopping.categories.edit', { name: category.name }),
          leading: (
            <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-mod-shopping/12 text-mod-shopping">
              <Icon aria-hidden className="size-5" />
            </span>
          ),
        };
      }),
    [categories],
  );
  return (
    <SortableManager
      title={t('shopping.categories.title')}
      hint={t('shopping.categories.hint')}
      newLabel={t('shopping.categories.new')}
      rows={rows}
      onBack={onBack}
      onNew={onNew}
      onEdit={(id) => {
        const category = categories.find((c) => c.id === id);
        if (category) onEdit(category);
      }}
      onReorder={onReorder}
    />
  );
}
