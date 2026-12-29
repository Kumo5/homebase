import { useMemo, useState } from 'react';
import { findDuplicateName } from '@/shared/catalog/manage';
import { reportError, toUserMessage } from '@/shared/errors/errors';
import { t } from '@/shared/i18n';
import { useData } from '@/shared/sync/DataProvider';
import { ConfirmDialog } from '@/shared/ui/confirm-dialog';
import { notify } from '@/shared/ui/notify';
import { SortableManager } from '@/shared/ui/sortable-manager';
import {
  createCategory,
  deleteCategory,
  reorderCategories,
  restoreCategory,
  updateCategory,
  type CategoryInput,
} from '../data/categories';
import type { CategoryRow } from '../data/tables';
import type { TaskView } from '../data/views';
import { CategoryDialog } from './CategoryDialog';
import { CategoryBadge } from './categoryStyle';

function run(task: Promise<unknown>, context: string) {
  task.catch((error: unknown) => {
    reportError(error, context);
    notify.error(toUserMessage(error));
  });
}

/** Kategorien (`?ansicht=kategorien`) oder Putzplan-Bereiche (`/putzplan?ansicht=verwalten`) verwalten, gilt für den ganzen Haushalt */
export function CategoryManager({
  areas,
  categories,
  tasks,
  shared,
  onBack,
}: {
  /** Bereiche statt Kategorien zeigen */
  areas: boolean;
  /** alle, auch die der anderen Seite (Namen dürfen nicht doppelt sein) */
  categories: CategoryRow[];
  tasks: readonly TaskView[];
  shared: boolean;
  onBack: () => void;
}) {
  const { db, userId, householdId } = useData();
  const [target, setTarget] = useState<CategoryRow | 'neu' | null>(null);
  const [leaving, setLeaving] = useState<CategoryRow | null>(null);
  const editing = target === 'neu' ? null : target;

  const rows = useMemo(
    () =>
      categories
        .filter((c) => c.cleaning_area === areas)
        .map((c) => ({
          id: c.id,
          name: c.name,
          editLabel: t('tasks.edit', { title: c.name }),
          leading: <CategoryBadge category={c} />,
        })),
    [categories, areas],
  );

  async function submit(input: CategoryInput) {
    try {
      if (editing) await updateCategory(db, editing.id, input);
      else await createCategory(db, { userId, householdId }, input);
      setTarget(null);
    } catch (error) {
      reportError(error, 'Kategorie speichern');
      notify.error(toUserMessage(error));
    }
  }

  function remove(category: CategoryRow) {
    run(
      deleteCategory(db, category.id).then(() =>
        notify.undo(t(category.cleaning_area ? 'tasks.area.deleted' : 'tasks.category.deleted', { name: category.name }), () => run(restoreCategory(db, category.id), 'Rückgängig')),
      ),
      'Kategorie löschen',
    );
  }

  function askRemove() {
    if (!editing) return;
    setTarget(null);
    // Ein Bereich mit Aufgaben: Die fielen aus dem Putzplan, das soll niemand aus Versehen tun
    if (editing.cleaning_area && tasks.some((task) => !task.done && task.category?.id === editing.id)) setLeaving(editing);
    else remove(editing);
  }

  return (
    <>
      <SortableManager
        backLabel={t(areas ? 'tasks.area.back' : 'tasks.category.back')}
        title={t(areas ? 'tasks.area.title' : 'tasks.category.title')}
        hint={shared && !areas ? `${t('tasks.category.hint')} ${t('tasks.category.hintShared')}` : t('tasks.category.hint')}
        newLabel={t(areas ? 'tasks.area.new' : 'tasks.category.new')}
        empty={t(areas ? 'tasks.area.empty' : 'tasks.category.empty')}
        rows={rows}
        onBack={onBack}
        onNew={() => setTarget('neu')}
        onEdit={(id) => setTarget(categories.find((c) => c.id === id) ?? null)}
        onReorder={(ids) => run(reorderCategories(db, householdId, ids), 'Reihenfolge speichern')}
      />
      <CategoryDialog
        target={target}
        newIsArea={areas}
        isDuplicate={(name) => Boolean(findDuplicateName(categories, name, editing?.id))}
        onClose={() => setTarget(null)}
        onSubmit={submit}
        onDelete={askRemove}
      />
      <ConfirmDialog
        open={leaving !== null}
        onOpenChange={(open) => !open && setLeaving(null)}
        title={t('tasks.category.deleteAreaTitle', { name: leaving?.name ?? '' })}
        description={t('tasks.category.deleteAreaText')}
        confirmLabel={t('tasks.area.delete')}
        destructive
        onConfirm={() => leaving && remove(leaving)}
      />
    </>
  );
}
