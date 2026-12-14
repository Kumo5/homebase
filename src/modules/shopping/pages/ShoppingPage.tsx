import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { toast } from 'sonner';
import { ArrowUpDown, Ellipsis, ListChecks, Pencil, ShoppingBasket, ShoppingCart, Tags, Trash2 } from 'lucide-react';
import type { QuickInput } from '@/shared/catalog/quickInput';
import {
  createCategory,
  otherCategoryId,
  reorderCategories,
  reorderItems,
  updateCategory,
} from '@/shared/catalog/repository';
import type { CategoryRow } from '@/shared/catalog/tables';
import { reportError, toUserMessage } from '@/shared/errors/errors';
import { t } from '@/shared/i18n';
import { useData } from '@/shared/sync/DataProvider';
import { Button } from '@/shared/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/shared/ui/dropdown-menu';
import { EmptyState } from '@/shared/ui/empty-state';
import { LoadingScreen } from '@/shared/ui/loading-screen';
import { PageHeader } from '@/shared/ui/page-header';
import { AddItemBar } from '../components/AddItemBar';
import { CategoryDialog, type CategoryInput } from '../components/CategoryDialog';
import { CategoryManager } from '../components/CategoryManager';
import { EntryEditSheet } from '../components/EntryEditSheet';
import { CheckedEntries, EntryGroups } from '../components/EntryGroups';
import { ListNameDialog } from '../components/ListNameDialog';
import { ListOverviewSheet, ListPickerButton } from '../components/ListOverview';
import { ListSwitcher } from '../components/ListSwitcher';
import { ShoppingMode } from '../components/ShoppingMode';
import { SortEntries } from '../components/SortEntries';
import { deleteCategory, restoreCategory } from '../data/categories';
import { checkedEntries, groupOpenEntries, toEntryViews, type EntryView } from '../data/grouping';
import { useCategories, useEntries, useItems, useLists, useMergeRepair, useShoppingSetup } from '../data/hooks';
import { saveEntryEdit } from '../data/merge';
import {
  addToList,
  createList,
  deleteList,
  deleteLists,
  finishShopping,
  removeEntries,
  removeEntry,
  renameList,
  restoreEntries,
  restoreList,
  restoreLists,
  setChecked,
  type EntryPatch,
} from '../data/repository';

const UNDO_MS = 6000;

/** Schreibfehler: technische Details in die Konsole, verständliche Meldung an die Person */
function showError(error: unknown, context: string) {
  reportError(error, context);
  toast.error(toUserMessage(error));
}

function run(task: Promise<unknown>, context: string) {
  task.catch((error: unknown) => showError(error, context));
}

/**
 * Hinzufügen läuft streng nacheinander: Ein Doppeltipp auf einen Favoriten sieht beim zweiten Mal den
 * ersten Eintrag schon und legt keinen zweiten an.
 */
let addQueue: Promise<unknown> = Promise.resolve();

/** Arbeitsweise der Liste: normal, Einträge auswählen (gemeinsam entfernen), Reihenfolge ändern */
type ListMode = 'normal' | 'select' | 'sort';

export default function ShoppingPage() {
  const ready = useShoppingSetup();
  const { db, userId, householdId } = useData();
  const ctx = { userId, householdId };
  const lists = useLists();
  const entries = useEntries();
  const items = useItems();
  const categories = useCategories();
  useMergeRepair(entries, items);
  const [params, setParams] = useSearchParams();
  const [editing, setEditing] = useState<EntryView | null>(null);
  const [nameDialog, setNameDialog] = useState<'create' | 'rename' | null>(null);
  const [overview, setOverview] = useState<{ open: boolean; select: boolean }>({ open: false, select: false });
  const [mode, setMode] = useState<ListMode>('normal');
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [categoryDialog, setCategoryDialog] = useState<{ open: boolean; category: CategoryRow | null }>({
    open: false,
    category: null,
  });

  const activeList = useMemo(() => {
    if (!lists?.length) return null;
    return lists.find((l) => l.id === params.get('liste')) ?? lists[0]!;
  }, [lists, params]);
  const shopping = params.get('modus') === 'einkaufen' && activeList !== null;
  const managingCategories = params.get('ansicht') === 'kategorien';

  const views = useMemo(
    () => (activeList && entries && items ? toEntryViews(entries.filter((e) => e.list_id === activeList.id), items) : []),
    [activeList, entries, items],
  );
  const groups = useMemo(() => groupOpenEntries(views, categories ?? []), [views, categories]);
  const checked = useMemo(() => checkedEntries(views), [views]);
  const openItemIds = useMemo(() => new Set(views.filter((v) => !v.checked_at).map((v) => v.item_id)), [views]);
  const openCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const e of entries ?? []) if (!e.checked_at) counts.set(e.list_id, (counts.get(e.list_id) ?? 0) + 1);
    return counts;
  }, [entries]);

  if (!ready || !lists || !entries || !items || !categories) return <LoadingScreen label={t('shopping.preparing')} />;

  function updateParams(patch: Record<string, string | null>) {
    if ('liste' in patch || 'modus' in patch || 'ansicht' in patch) {
      setMode('normal');
      setSelected(new Set());
    }
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        for (const [key, value] of Object.entries(patch)) {
          if (value === null) next.delete(key);
          else next.set(key, value);
        }
        return next;
      },
      { replace: !('modus' in patch) && !('ansicht' in patch) },
    );
  }

  function startMode(next: ListMode) {
    setSelected(new Set());
    setMode(next);
  }

  // ---- Aktionen: Einträge ----

  async function handleAdd(input: QuickInput) {
    if (!activeList) return;
    const listId = activeList.id;
    const task = addQueue.then(() => addToList(db, ctx, listId, input));
    addQueue = task.catch(() => undefined);
    try {
      const result = await task;
      if (result.status === 'exists') {
        toast(
          result.updated
            ? t('shopping.add.alreadyUpdated', { name: result.item.name })
            : t('shopping.add.already', { name: result.item.name }),
        );
      }
    } catch (error) {
      showError(error, 'Artikel hinzufügen');
      throw error;
    }
  }

  function handleToggle(entry: EntryView, value: boolean) {
    run(setChecked(db, entry.id, value, userId), 'Abhaken');
  }

  async function handleSave(entry: EntryView, patch: EntryPatch, favorite: boolean, name: string) {
    try {
      const result = await saveEntryEdit(
        db,
        ctx,
        { ...entry, isFavorite: Boolean(entry.item?.is_favorite) },
        { patch, favorite, name },
      );
      if (result?.status === 'moved') toast(t('shopping.entry.renamed', { from: entry.name, to: result.item.name }));
      setEditing(null);
    } catch (error) {
      showError(error, 'Eintrag speichern');
    }
  }

  function handleRemove(entry: EntryView) {
    setEditing(null);
    run(
      removeEntry(db, entry.id).then(() =>
        toast(t('shopping.entry.removed', { name: entry.name }), {
          duration: UNDO_MS,
          action: { label: t('common.undo'), onClick: () => run(restoreEntries(db, [entry.id]), 'Rückgängig') },
        }),
      ),
      'Eintrag entfernen',
    );
  }

  function toggleSelected(entry: EntryView) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(entry.id)) next.delete(entry.id);
      else next.add(entry.id);
      return next;
    });
  }

  function handleRemoveSelected() {
    const ids = [...selected].filter((id) => views.some((v) => v.id === id));
    if (!ids.length) return;
    startMode('normal');
    run(
      removeEntries(db, ids).then(() =>
        toast(ids.length === 1 ? t('shopping.select.removed.one') : t('shopping.select.removed.many', { count: ids.length }), {
          duration: UNDO_MS,
          action: { label: t('common.undo'), onClick: () => run(restoreEntries(db, ids), 'Rückgängig') },
        }),
      ),
      'Einträge entfernen',
    );
  }

  function handleFinish() {
    if (!activeList) return;
    // Alles erledigt → zurück zur Liste, statt einen leeren Einkaufsmodus stehen zu lassen
    if (shopping && groups.length === 0) updateParams({ modus: null });
    run(
      finishShopping(db, activeList.id).then((ids) => {
        if (!ids.length) return;
        toast(ids.length === 1 ? t('shopping.finished.one') : t('shopping.finished.many', { count: ids.length }), {
          duration: UNDO_MS,
          action: { label: t('common.undo'), onClick: () => run(restoreEntries(db, ids), 'Rückgängig') },
        });
      }),
      'Einkauf abschließen',
    );
  }

  // ---- Aktionen: Listen ----

  async function handleListName(name: string) {
    try {
      if (nameDialog === 'create') {
        const list = await createList(db, ctx, name);
        updateParams({ liste: list.id });
      } else if (activeList) {
        await renameList(db, activeList.id, name);
      }
      setNameDialog(null);
    } catch (error) {
      showError(error, 'Liste speichern');
    }
  }

  function handleDeleteList() {
    if (!activeList) return;
    const list = activeList;
    run(
      deleteList(db, list.id).then(() => {
        updateParams({ liste: null });
        toast(t('shopping.list.deleted', { name: list.name }), {
          duration: UNDO_MS,
          action: {
            label: t('common.undo'),
            onClick: () => run(restoreList(db, list.id).then(() => updateParams({ liste: list.id })), 'Rückgängig'),
          },
        });
      }),
      'Liste löschen',
    );
  }

  function handleDeleteLists(ids: string[]) {
    if (!ids.length) return;
    const names = (lists ?? []).filter((l) => ids.includes(l.id)).map((l) => l.name);
    setOverview({ open: false, select: false });
    run(
      deleteLists(db, ids).then(() => {
        if (activeList && ids.includes(activeList.id)) updateParams({ liste: null });
        toast(ids.length === 1 ? t('shopping.list.deleted', { name: names[0] ?? '' }) : t('shopping.lists.deletedMany', { count: ids.length }), {
          duration: UNDO_MS,
          action: { label: t('common.undo'), onClick: () => run(restoreLists(db, ids), 'Rückgängig') },
        });
      }),
      'Listen löschen',
    );
  }

  // ---- Aktionen: Reihenfolge und Kategorien ----

  function handleMoveCategories(ids: string[]) {
    run(reorderCategories(db, householdId, ids), 'Reihenfolge speichern');
  }

  function handleMoveItems(categoryId: string | null, itemIds: string[]) {
    run(reorderItems(db, householdId, categoryId, itemIds), 'Reihenfolge speichern');
  }

  async function handleCategorySubmit(input: CategoryInput) {
    try {
      if (categoryDialog.category) await updateCategory(db, categoryDialog.category.id, input);
      else await createCategory(db, ctx, input);
      setCategoryDialog({ open: false, category: null });
    } catch (error) {
      showError(error, 'Kategorie speichern');
    }
  }

  function handleCategoryDelete() {
    const category = categoryDialog.category;
    if (!category) return;
    setCategoryDialog({ open: false, category: null });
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

  // ---- Darstellung ----

  const dialogs = (
    <>
      <EntryEditSheet
        entry={editing}
        categories={categories}
        onClose={() => setEditing(null)}
        onSave={handleSave}
        onRemove={handleRemove}
      />
      <ListNameDialog
        open={nameDialog !== null}
        mode={nameDialog ?? 'create'}
        initialName={nameDialog === 'rename' ? activeList?.name : ''}
        onOpenChange={(open) => !open && setNameDialog(null)}
        onSubmit={handleListName}
      />
      <ListOverviewSheet
        open={overview.open}
        startInSelect={overview.select}
        lists={lists}
        activeId={activeList?.id ?? null}
        openCounts={openCounts}
        onOpenChange={(open) => !open && setOverview({ open: false, select: false })}
        onSelectList={(id) => {
          setOverview({ open: false, select: false });
          updateParams({ liste: id });
        }}
        onNew={() => {
          setOverview({ open: false, select: false });
          setNameDialog('create');
        }}
        onDelete={handleDeleteLists}
      />
      <CategoryDialog
        open={categoryDialog.open}
        category={categoryDialog.category}
        canDelete={categoryDialog.category?.id !== otherCategoryId(householdId)}
        onOpenChange={(open) => !open && setCategoryDialog({ open: false, category: null })}
        onSubmit={handleCategorySubmit}
        onDelete={handleCategoryDelete}
      />
    </>
  );

  if (managingCategories) {
    return (
      <>
        <CategoryManager
          categories={categories}
          onBack={() => updateParams({ ansicht: null })}
          onNew={() => setCategoryDialog({ open: true, category: null })}
          onEdit={(category) => setCategoryDialog({ open: true, category })}
          onReorder={handleMoveCategories}
        />
        {dialogs}
      </>
    );
  }

  if (shopping && activeList) {
    return (
      <>
        <ShoppingMode
          listName={activeList.name}
          groups={groups}
          checked={checked}
          onToggle={handleToggle}
          onFinish={handleFinish}
          onExit={() => updateParams({ modus: null })}
        />
        {dialogs}
      </>
    );
  }

  if (!activeList) {
    return (
      <>
        <PageHeader title={t('shopping.title')} />
        <EmptyState
          icon={ShoppingBasket}
          accent="shopping"
          title={t('shopping.noLists.title')}
          text={t('shopping.noLists.text')}
          action={<Button onClick={() => setNameDialog('create')}>{t('shopping.list.new')}</Button>}
        />
        {dialogs}
      </>
    );
  }

  const isEmpty = groups.length === 0 && checked.length === 0;
  const selection = mode === 'select' ? { selected, onSelect: toggleSelected } : undefined;
  const selectedCount = [...selected].filter((id) => views.some((v) => v.id === id)).length;

  return (
    <div className="lg:grid lg:grid-cols-[15rem_minmax(0,1fr)] lg:gap-8">
      <aside className="pb-4 lg:sticky lg:top-6 lg:self-start lg:pt-14 lg:pb-0">
        <ListPickerButton list={activeList} total={lists.length} onOpen={() => setOverview({ open: true, select: false })} />
        <ListSwitcher
          lists={lists}
          activeId={activeList.id}
          openCounts={openCounts}
          onSelect={(id) => updateParams({ liste: id })}
          onNew={() => setNameDialog('create')}
          onManage={() => setOverview({ open: true, select: true })}
        />
      </aside>

      <div className="min-w-0 max-w-2xl">
        {mode === 'sort' ? (
          <>
            <PageHeader
              title={t('shopping.sort.title')}
              actions={<Button onClick={() => startMode('normal')}>{t('shopping.sort.done')}</Button>}
            />
            <p className="pb-5 text-muted-foreground">{t('shopping.sort.hint')}</p>
            <SortEntries groups={groups} onMoveCategory={handleMoveCategories} onMoveItems={handleMoveItems} />
          </>
        ) : (
          <>
            <PageHeader
              title={activeList.name}
              actions={
                mode === 'normal' ? (
                  <>
                    <Button
                      className="bg-mod-shopping text-on-accent hover:bg-mod-shopping/90"
                      disabled={isEmpty}
                      onClick={() => updateParams({ modus: 'einkaufen' })}
                    >
                      <ShoppingCart />
                      {t('shopping.mode.start')}
                    </Button>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="outline" size="icon" aria-label={t('shopping.menu')}>
                          <Ellipsis />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem disabled={isEmpty} onSelect={() => startMode('select')}>
                          <ListChecks />
                          {t('shopping.select.start')}
                        </DropdownMenuItem>
                        <DropdownMenuItem disabled={groups.length === 0} onSelect={() => startMode('sort')}>
                          <ArrowUpDown />
                          {t('shopping.sort.start')}
                        </DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => updateParams({ ansicht: 'kategorien' })}>
                          <Tags />
                          {t('shopping.categories.manage')}
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem onSelect={() => setNameDialog('rename')}>
                          <Pencil />
                          {t('shopping.list.rename')}
                        </DropdownMenuItem>
                        <DropdownMenuItem variant="destructive" onSelect={handleDeleteList}>
                          <Trash2 />
                          {t('shopping.list.delete')}
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </>
                ) : null
              }
            />

            {mode === 'select' ? (
              <div className="sticky top-0 z-10 -mx-4 flex flex-wrap items-center gap-2 border-b border-border bg-background/95 px-4 pt-2 pb-3 backdrop-blur md:static md:mx-0 md:border-0 md:bg-transparent md:px-0 md:pt-0 md:backdrop-blur-none">
                <p className="min-w-0 flex-1 basis-40 font-semibold" aria-live="polite">
                  {selectedCount ? t('shopping.select.count', { count: selectedCount }) : t('shopping.select.hint')}
                </p>
                <div className="ml-auto flex gap-2">
                  <Button variant="ghost" onClick={() => setSelected(new Set(views.map((v) => v.id)))}>
                    {t('shopping.select.all')}
                  </Button>
                  <Button variant="outline" onClick={() => startMode('normal')}>
                    {t('common.cancel')}
                  </Button>
                  <Button variant="destructive" disabled={selectedCount === 0} onClick={handleRemoveSelected}>
                    <Trash2 />
                    {t('shopping.select.remove')}
                  </Button>
                </div>
              </div>
            ) : (
              <div className="sticky top-0 z-10 -mx-4 bg-background/95 px-4 pt-2 pb-4 backdrop-blur md:static md:mx-0 md:bg-transparent md:px-0 md:pt-0 md:backdrop-blur-none">
                <AddItemBar items={items} openItemIds={openItemIds} onAdd={handleAdd} />
              </div>
            )}

            <div className="flex flex-col gap-6 pt-2">
              {isEmpty ? (
                <EmptyState
                  icon={ShoppingBasket}
                  accent="shopping"
                  title={t('shopping.empty.title')}
                  text={t('shopping.empty.text')}
                />
              ) : (
                <>
                  <EntryGroups groups={groups} onToggle={handleToggle} onEdit={setEditing} selection={selection} />
                  <CheckedEntries
                    entries={checked}
                    onFinish={handleFinish}
                    onToggle={handleToggle}
                    onEdit={setEditing}
                    selection={selection}
                  />
                </>
              )}
            </div>
          </>
        )}
      </div>
      {dialogs}
    </div>
  );
}
