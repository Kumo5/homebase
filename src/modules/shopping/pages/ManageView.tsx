import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import {
  createStore,
  deleteStore,
  findDuplicateName,
  forgetItems,
  renameStore,
  reorderStores,
  restoreItems,
  restoreStore,
} from '@/shared/catalog/manage';
import { createCategory, otherCategoryId, reorderCategories, updateCategory } from '@/shared/catalog/repository';
import type { CategoryRow, ItemRow, StoreRow } from '@/shared/catalog/tables';
import { reportError, toUserMessage } from '@/shared/errors/errors';
import { t } from '@/shared/i18n';
import { cn } from '@/shared/lib/utils';
import { useData } from '@/shared/sync/DataProvider';
import { LoadingScreen } from '@/shared/ui/loading-screen';
import { CategoryDialog, type CategoryInput } from '../components/CategoryDialog';
import { CategoryManager } from '../components/CategoryManager';
import { ItemDialog, type ItemEditInput } from '../components/ItemDialog';
import { ItemManager } from '../components/ItemManager';
import { PriorityDialog } from '../components/PriorityDialog';
import { colorClasses, priorityIcon } from '../components/priorityStyle';
import { SortableManager } from '@/shared/ui/sortable-manager';
import { StoreDialog } from '../components/StoreDialog';
import { deleteCategory, restoreCategory } from '../data/categories';
import { useCategories, useItems, usePriorityRows, useStores } from '../data/hooks';
import { saveItemEdit } from '../data/items';
import { showImageToast } from '@/shared/files/imageToast';
import { applyImageDraft } from '@/shared/files/store';
import {
  createPriority,
  deletePriority,
  priorityInfo,
  priorityLevel,
  reorderPriorities,
  restorePriority,
  updatePriority,
  type PriorityInput,
} from '../data/priorities';
import type { PriorityRow } from '../data/tables';

export const UNDO_MS = 6000;

/** Verwaltungsansichten des Einkaufs (Parameter `ansicht`) */
export const MANAGE_VIEWS = ['kategorien', 'geschaefte', 'prioritaeten', 'artikel'] as const;
export type ManageViewName = (typeof MANAGE_VIEWS)[number];

export function isManageView(value: string | null): value is ManageViewName {
  return (MANAGE_VIEWS as readonly string[]).includes(value ?? '');
}

function showError(error: unknown, context: string) {
  reportError(error, context);
  toast.error(toUserMessage(error));
}

function run(task: Promise<unknown>, context: string) {
  task.catch((error: unknown) => showError(error, context));
}

/**
 * Kategorien, Geschäfte, Prioritäten und bekannte Artikel verwalten (gilt für den ganzen Haushalt).
 * Jede Ansicht hat eine eigene Adresse (?ansicht=…), damit die Zurück-Taste zur Liste führt.
 */
export function ManageView({ view, onBack }: { view: ManageViewName; onBack: () => void }) {
  const categories = useCategories();
  const stores = useStores();
  const priorityRows = usePriorityRows();
  const items = useItems();
  if (!categories || !stores || !priorityRows || !items) return <LoadingScreen label={t('shopping.preparing')} />;
  if (view === 'kategorien') return <Categories categories={categories} onBack={onBack} />;
  if (view === 'geschaefte') return <Stores stores={stores} onBack={onBack} />;
  if (view === 'prioritaeten') return <Priorities rows={priorityRows} onBack={onBack} />;
  return <Items items={items} categories={categories} stores={stores} onBack={onBack} />;
}

// ------------------------------------------------------------------------------------------------ Kategorien

function Categories({ categories, onBack }: { categories: CategoryRow[]; onBack: () => void }) {
  const { db, userId, householdId } = useData();
  const [dialog, setDialog] = useState<{ open: boolean; category: CategoryRow | null }>({ open: false, category: null });

  async function submit(input: CategoryInput) {
    try {
      const { image, ...fields } = input;
      const saved = dialog.category
        ? await updateCategory(db, dialog.category.id, fields)
        : await createCategory(db, { userId, householdId }, fields);
      const change = saved
        ? await applyImageDraft(db, { table: 'categories', id: saved.id, householdId, folder: 'einkauf' }, image)
        : null;
      setDialog({ open: false, category: null });
      // Rückgängig nur bei bestehenden Kategorien (bei einer neuen ist „Bild entfernen“ im Dialog dasselbe)
      if (dialog.category) showImageToast(db, change, fields.name.trim() || dialog.category.name, UNDO_MS);
    } catch (error) {
      showError(error, 'Kategorie speichern');
    }
  }

  function remove() {
    const category = dialog.category;
    if (!category) return;
    setDialog({ open: false, category: null });
    run(
      deleteCategory(db, householdId, category.id).then((deleted) =>
        toast(t('shopping.categories.deleted', { name: category.name }), {
          duration: UNDO_MS,
          action: { label: t('common.undo'), onClick: () => run(restoreCategory(db, deleted), 'Rückgängig') },
        }),
      ),
      'Kategorie löschen',
    );
  }

  return (
    <>
      <CategoryManager
        categories={categories}
        onBack={onBack}
        onNew={() => setDialog({ open: true, category: null })}
        onEdit={(category) => setDialog({ open: true, category })}
        onReorder={(ids) => run(reorderCategories(db, householdId, ids), 'Reihenfolge speichern')}
      />
      <CategoryDialog
        open={dialog.open}
        category={dialog.category}
        canDelete={dialog.category?.id !== otherCategoryId(householdId)}
        isDuplicate={(name) => Boolean(findDuplicateName(categories, name, dialog.category?.id))}
        onOpenChange={(open) => !open && setDialog({ open: false, category: null })}
        onSubmit={submit}
        onDelete={remove}
      />
    </>
  );
}

// ------------------------------------------------------------------------------------------------ Geschäfte

function Stores({ stores, onBack }: { stores: StoreRow[]; onBack: () => void }) {
  const { db, userId, householdId } = useData();
  const [dialog, setDialog] = useState<{ open: boolean; store: StoreRow | null }>({ open: false, store: null });
  const rows = useMemo(
    () => stores.map((s) => ({ id: s.id, name: s.name, editLabel: t('shopping.stores.edit', { name: s.name }) })),
    [stores],
  );

  async function submit(name: string) {
    try {
      if (dialog.store) await renameStore(db, dialog.store.id, name);
      else await createStore(db, { userId, householdId }, name);
      setDialog({ open: false, store: null });
    } catch (error) {
      showError(error, 'Geschäft speichern');
    }
  }

  function remove() {
    const store = dialog.store;
    if (!store) return;
    setDialog({ open: false, store: null });
    run(
      deleteStore(db, store.id).then(() =>
        toast(t('shopping.stores.deleted', { name: store.name }), {
          duration: UNDO_MS,
          action: { label: t('common.undo'), onClick: () => run(restoreStore(db, store.id), 'Rückgängig') },
        }),
      ),
      'Geschäft löschen',
    );
  }

  return (
    <>
      <SortableManager
        backLabel={t('shopping.categories.back')}
        title={t('shopping.stores.title')}
        hint={t('shopping.stores.hint')}
        newLabel={t('shopping.stores.new')}
        empty={t('shopping.stores.empty')}
        rows={rows}
        onBack={onBack}
        onNew={() => setDialog({ open: true, store: null })}
        onEdit={(id) => setDialog({ open: true, store: stores.find((s) => s.id === id) ?? null })}
        onReorder={(ids) => run(reorderStores(db, householdId, ids), 'Reihenfolge speichern')}
      />
      <StoreDialog
        open={dialog.open}
        store={dialog.store}
        isDuplicate={(name) => Boolean(findDuplicateName(stores, name, dialog.store?.id))}
        onOpenChange={(open) => !open && setDialog({ open: false, store: null })}
        onSubmit={submit}
        onDelete={remove}
      />
    </>
  );
}

// ------------------------------------------------------------------------------------------------ Prioritäten

function Priorities({ rows: allRows, onBack }: { rows: PriorityRow[]; onBack: () => void }) {
  const { db, userId, householdId } = useData();
  const [dialog, setDialog] = useState<{ open: boolean; priority: PriorityRow | null }>({ open: false, priority: null });
  const info = useMemo(() => priorityInfo(allRows, householdId), [allRows, householdId]);
  const normalName = info.byId.get(info.normalId)?.name ?? t('shopping.priority.preset.normal');
  const rows = useMemo(
    () =>
      info.list.map((p) => {
        const Icon = priorityIcon(p.icon);
        const colors = colorClasses(p.color);
        const level = priorityLevel(p.id, info);
        return {
          id: p.id,
          name: p.name,
          editLabel: t('shopping.priorities.edit', { name: p.name }),
          sub: t(`shopping.priorities.level.${level}`),
          leading: (
            <span className={cn('flex size-9 shrink-0 items-center justify-center rounded-lg', colors.soft, colors.text)}>
              <Icon aria-hidden className="size-5" />
            </span>
          ),
        };
      }),
    [info],
  );

  async function submit(input: PriorityInput) {
    try {
      if (dialog.priority) await updatePriority(db, dialog.priority.id, input);
      else await createPriority(db, { userId, householdId }, input);
      setDialog({ open: false, priority: null });
    } catch (error) {
      showError(error, 'Priorität speichern');
    }
  }

  function remove() {
    const priority = dialog.priority;
    if (!priority) return;
    setDialog({ open: false, priority: null });
    run(
      deletePriority(db, householdId, priority.id).then(() =>
        toast(t('shopping.priorities.deleted', { name: priority.name, normal: normalName }), {
          duration: UNDO_MS,
          action: { label: t('common.undo'), onClick: () => run(restorePriority(db, priority.id), 'Rückgängig') },
        }),
      ),
      'Priorität löschen',
    );
  }

  return (
    <>
      <SortableManager
        backLabel={t('shopping.categories.back')}
        title={t('shopping.priorities.title')}
        hint={t('shopping.priorities.hint', { normal: normalName })}
        newLabel={t('shopping.priorities.new')}
        rows={rows}
        onBack={onBack}
        onNew={() => setDialog({ open: true, priority: null })}
        onEdit={(id) => setDialog({ open: true, priority: info.byId.get(id) ?? null })}
        onReorder={(ids) => run(reorderPriorities(db, householdId, ids), 'Reihenfolge speichern')}
      />
      <PriorityDialog
        open={dialog.open}
        priority={dialog.priority}
        canDelete={dialog.priority?.id !== info.normalId}
        normalName={normalName}
        isDuplicate={(name) => Boolean(findDuplicateName(info.list, name, dialog.priority?.id))}
        onOpenChange={(open) => !open && setDialog({ open: false, priority: null })}
        onSubmit={submit}
        onDelete={remove}
      />
    </>
  );
}

// ------------------------------------------------------------------------------------------------ Artikel

function Items({
  items,
  categories,
  stores,
  onBack,
}: {
  items: ItemRow[];
  categories: CategoryRow[];
  stores: StoreRow[];
  onBack: () => void;
}) {
  const { db, userId, householdId } = useData();
  const [editing, setEditing] = useState<ItemRow | null>(null);

  async function save(item: ItemRow, input: ItemEditInput) {
    try {
      const { image, ...fields } = input;
      const result = await saveItemEdit(db, { userId, householdId }, item.id, fields);
      if (result?.status === 'moved') toast(t('shopping.entry.renamed', { from: item.name, to: result.item.name }));
      const target = result?.item ?? item;
      const change = await applyImageDraft(db, { table: 'items', id: target.id, householdId, folder: 'einkauf' }, image);
      setEditing(null);
      showImageToast(db, change, target.name, UNDO_MS);
    } catch (error) {
      showError(error, 'Artikel speichern');
    }
  }

  function forget(list: ItemRow[]) {
    if (!list.length) return;
    setEditing(null);
    run(
      forgetItems(
        db,
        list.map((i) => i.id),
      ).then((forgotten) =>
        toast(
          list.length === 1
            ? t('shopping.items.forgotten.one', { name: list[0]!.name })
            : t('shopping.items.forgotten.many', { count: list.length }),
          {
            description: t('shopping.items.forgetHint'),
            duration: UNDO_MS,
            action: { label: t('common.undo'), onClick: () => run(restoreItems(db, forgotten), 'Rückgängig') },
          },
        ),
      ),
      'Artikel vergessen',
    );
  }

  return (
    <>
      <ItemManager items={items} categories={categories} stores={stores} onBack={onBack} onEdit={setEditing} onForget={forget} />
      <ItemDialog
        item={editing}
        categories={categories}
        stores={stores}
        onClose={() => setEditing(null)}
        onSave={save}
        onForget={(item) => forget([item])}
      />
    </>
  );
}
