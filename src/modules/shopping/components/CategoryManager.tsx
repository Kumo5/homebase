import { useMemo } from 'react';
import { CategoryAvatar } from '@/shared/catalog/CategoryAvatar';
import type { CategoryRow } from '@/shared/catalog/tables';
import { t } from '@/shared/i18n';
import { SortableManager } from '@/shared/ui/sortable-manager';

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
      categories.map((category) => ({
        id: category.id,
        name: category.name,
        editLabel: t('shopping.categories.edit', { name: category.name }),
        leading: <CategoryAvatar category={category} size="md" />,
      })),
    [categories],
  );
  return (
    <SortableManager
      backLabel={t('shopping.categories.back')}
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
