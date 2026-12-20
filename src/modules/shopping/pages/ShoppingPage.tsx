import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { toast } from 'sonner';
import {
  ArrowUpDown,
  Ellipsis,
  Flag,
  ListChecks,
  Package,
  Pencil,
  ShoppingBasket,
  ShoppingCart,
  Store,
  Tags,
  Trash2,
} from 'lucide-react';
import type { QuickInput } from '@/shared/catalog/quickInput';
import { reorderCategories, reorderItems } from '@/shared/catalog/repository';
import { reportError, toUserMessage } from '@/shared/errors/errors';
import { t } from '@/shared/i18n';
import { useHiddenModules } from '@/shared/modules/hiddenModules';
import { useData } from '@/shared/sync/DataProvider';
import { PANTRY_MODULE_ID, RestockSheet, type BoughtEntry } from '@/modules/pantry/api';
import { RestockOffer } from '../components/RestockOffer';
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
import { ReadOnlyNotice } from '@/shared/ui/read-only-notice';
import { AddItemBar, type AddItemTexts } from '@/shared/catalog/AddItemBar';
import { EntryEditSheet } from '../components/EntryEditSheet';
import { CheckedEntries, EntryGroups } from '../components/EntryGroups';
import { FilterBar, HiddenHint } from '../components/FilterBar';
import { ListNameDialog } from '../components/ListNameDialog';
import { ListOverviewSheet, ListPickerButton } from '../components/ListOverview';
import { ListSwitcher } from '../components/ListSwitcher';
import { colorClasses, priorityIcon } from '../components/priorityStyle';
import { ShoppingMode } from '../components/ShoppingMode';
import { SortEntries } from '../components/SortEntries';
import { applyEntryFilter, NO_FILTER, useEntryFilter } from '../data/filter';
import { checkedEntries, groupOpenEntries, toEntryViews, type EntryView } from '../data/grouping';
import {
  useCategories,
  useEntries,
  useItems,
  useLists,
  useMergeRepair,
  usePriorityRows,
  useShoppingSetup,
  useStores,
} from '../data/hooks';
import { saveEntryEdit } from '../data/merge';
import { priorityInfo, storedPriorityId } from '../data/priorities';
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
  restoreEntriesPriority,
  restoreList,
  restoreLists,
  setChecked,
  setEntriesPriority,
  type EntryPatch,
} from '../data/repository';
import { isManageView, ManageView, UNDO_MS, type ManageViewName } from './ManageView';
import { showImageToast } from '@/shared/files/imageToast';
import { applyImageDraft } from '@/shared/files/store';
import type { ImageDraft } from '@/shared/files/types';

const ADD_TEXTS: AddItemTexts = {
  label: 'shopping.add.label',
  placeholder: 'shopping.add.placeholder',
  submit: 'shopping.add.submit',
  suggestions: 'shopping.suggestions',
  newItem: 'shopping.add.new',
  favorites: 'shopping.favorites',
  favoriteAdd: 'shopping.favorites.add',
};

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

/**
 * Einkauf. Ansichten über die Adresse (Zurück-Taste führt jeweils zurück):
 * - `liste=<id>` aktive Liste
 * - `modus=einkaufen` Einkaufsmodus, `modus=sortieren` Reihenfolge ändern
 * - `ansicht=kategorien|geschaefte|prioritaeten|artikel` Verwaltung
 * - `listen=alle` / `neu=liste` (von der Startseiten-Kachel): öffnet einmalig die Listen-Übersicht bzw.
 *   „Neue Liste“ und verschwindet dann aus der Adresse (Zurück führt zur Startseite)
 * „Einträge auswählen“ bleibt ein Zustand der Seite (kurzlebig, kein eigener Schritt zurück).
 */
export default function ShoppingPage() {
  const ready = useShoppingSetup();
  const { db, userId, householdId, canWrite, households } = useData();
  const ctx = { userId, householdId };
  // Gäste sehen alles, ändern nichts (Phase 7b); putRow sperrt zusätzlich
  const readOnly = !canWrite;
  const householdName = households.find((h) => h.id === householdId)?.name ?? '';
  const blocked = () => toast(t('guest.readOnly'));
  const lists = useLists();
  const entries = useEntries();
  const items = useItems();
  const categories = useCategories();
  const priorityRows = usePriorityRows();
  const stores = useStores();
  useMergeRepair(entries, items);
  const [params, setParams] = useSearchParams();
  const [filter, setFilter] = useEntryFilter(householdId);
  const [editing, setEditing] = useState<EntryView | null>(null);
  const [nameDialog, setNameDialog] = useState<'create' | 'rename' | null>(null);
  const [overview, setOverview] = useState<{ open: boolean; select: boolean }>({ open: false, select: false });
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  // Angebot „in den Vorrat legen“ nach dem Abschließen (Phase 4b); nur wenn der Vorrat nicht ausgeblendet ist
  const { hidden: hiddenModules } = useHiddenModules();
  const pantryVisible = !hiddenModules.has(PANTRY_MODULE_ID);
  // Gehört zu einer Liste: Wechselt man die Liste, ist das Angebot nicht mehr zu sehen
  const [restockOffer, setRestockOffer] = useState<{ listId: string; entries: BoughtEntry[] } | null>(null);
  const [restocking, setRestocking] = useState<BoughtEntry[] | null>(null);

  const activeList = useMemo(() => {
    if (!lists?.length) return null;
    return lists.find((l) => l.id === params.get('liste')) ?? lists[0]!;
  }, [lists, params]);
  const modus = params.get('modus');
  const shopping = modus === 'einkaufen' && activeList !== null;
  // Sortieren und Verwalten ändern Daten: für Gäste nicht (auch nicht über eine alte Adresse)
  const sorting = modus === 'sortieren' && activeList !== null && canWrite;
  const view = params.get('ansicht');

  const info = useMemo(() => priorityInfo(priorityRows ?? [], householdId), [priorityRows, householdId]);
  const views = useMemo(
    () =>
      activeList && entries && items
        ? toEntryViews(
            entries.filter((e) => e.list_id === activeList.id),
            items,
            { priorities: info, stores: stores ?? [] },
          )
        : [],
    [activeList, entries, items, info, stores],
  );
  const storeIds = useMemo(() => new Set((stores ?? []).map((s) => s.id)), [stores]);
  // Liste: nur Geschäftsfilter; Einkaufsmodus: Priorität UND Geschäft
  const filtered = useMemo(
    () => applyEntryFilter(views, filter, { priorities: info, storeIds, usePriority: shopping }),
    [views, filter, info, storeIds, shopping],
  );
  const hiddenOpen = useMemo(() => {
    const visible = new Set(filtered.visible.map((v) => v.id));
    return views.filter((v) => !v.checked_at && !visible.has(v.id)).length;
  }, [views, filtered]);
  const groups = useMemo(() => groupOpenEntries(filtered.visible, categories ?? []), [filtered, categories]);
  const allGroups = useMemo(() => groupOpenEntries(views, categories ?? []), [views, categories]);
  const checked = useMemo(() => checkedEntries(filtered.visible), [filtered]);
  const openItemIds = useMemo(() => new Set(views.filter((v) => !v.checked_at).map((v) => v.item_id)), [views]);
  const openCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const e of entries ?? []) if (!e.checked_at) counts.set(e.list_id, (counts.get(e.list_id) ?? 0) + 1);
    return counts;
  }, [entries]);

  // Einmalige Aufträge aus der Adresse (Startseiten-Kachel): ausführen und ohne neuen Verlaufsschritt entfernen
  const listsLoaded = ready && lists !== undefined;
  useEffect(() => {
    if (!listsLoaded) return;
    const showAll = params.get('listen') === 'alle';
    const createNew = params.get('neu') === 'liste';
    if (!showAll && !createNew) return;
    if (showAll) setOverview({ open: true, select: false });
    if (createNew && !readOnly) setNameDialog('create');
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.delete('listen');
        next.delete('neu');
        return next;
      },
      { replace: true },
    );
  }, [listsLoaded, params, setParams]);

  if (!ready || !lists || !entries || !items || !categories || !priorityRows || !stores) {
    return <LoadingScreen label={t('shopping.preparing')} />;
  }

  function updateParams(patch: Record<string, string | null>) {
    if ('liste' in patch || 'modus' in patch || 'ansicht' in patch) {
      setSelecting(false);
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
      // Einkaufsmodus, Sortieren und Verwaltung sind eigene Schritte im Verlauf (Zurück-Taste)
      { replace: !(patch.modus || patch.ansicht) },
    );
  }

  /** Zurück aus Einkaufsmodus/Sortieren/Verwaltung: Verlauf nutzen, sonst Adresse direkt ändern */
  function leave(key: 'modus' | 'ansicht') {
    if (window.history.state?.idx > 0) window.history.back();
    else updateParams({ [key]: null });
  }

  function startSelecting() {
    setSelected(new Set());
    setSelecting(true);
  }

  function stopSelecting() {
    setSelecting(false);
    setSelected(new Set());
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
        const name = result.item.name;
        const priority = info.byId.get(result.entry.priority_id ?? '')?.name ?? '';
        toast(
          result.quantityChanged && result.priorityChanged
            ? t('shopping.add.alreadyBoth', { name, priority })
            : result.priorityChanged
              ? t('shopping.add.alreadyPriority', { name, priority })
              : result.updated
                ? t('shopping.add.alreadyUpdated', { name })
                : t('shopping.add.already', { name }),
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

  async function handleSave(entry: EntryView, patch: EntryPatch, favorite: boolean, name: string, image: ImageDraft) {
    try {
      const result = await saveEntryEdit(
        db,
        ctx,
        { ...entry, isFavorite: Boolean(entry.item?.is_favorite) },
        { patch, favorite, name },
      );
      if (result?.status === 'moved') toast(t('shopping.entry.renamed', { from: entry.name, to: result.item.name }));
      // Foto gehört zum Artikel; nach einem Umzug zum neuen Artikel
      const itemId = result?.item.id ?? entry.item_id;
      const change = await applyImageDraft(db, { table: 'items', id: itemId, householdId, folder: 'einkauf' }, image);
      setEditing(null);
      showImageToast(db, change, result?.item.name ?? entry.name, UNDO_MS);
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

  const selectedIds = [...selected].filter((id) => filtered.visible.some((v) => v.id === id));

  function handleRemoveSelected() {
    const ids = selectedIds;
    if (!ids.length) return;
    stopSelecting();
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

  function handlePrioritySelected(priorityId: string, name: string) {
    const ids = selectedIds;
    if (!ids.length) return;
    stopSelecting();
    run(
      setEntriesPriority(db, ids, storedPriorityId(priorityId, householdId)).then((before) =>
        toast(ids.length === 1 ? t('shopping.select.prioritySetOne', { name }) : t('shopping.select.prioritySet', { name, count: ids.length }), {
          duration: UNDO_MS,
          action: { label: t('common.undo'), onClick: () => run(restoreEntriesPriority(db, before), 'Rückgängig') },
        }),
      ),
      'Priorität setzen',
    );
  }

  function handleFinish() {
    if (!activeList) return;
    // Alles erledigt → zurück zur Liste, statt einen leeren Einkaufsmodus stehen zu lassen
    if (shopping && allGroups.length === 0) leave('modus');
    // Was gekauft wurde, merken, bevor die Einträge verschwinden (für das Angebot „in den Vorrat legen“)
    const before = new Map(views.map((v) => [v.id, v]));
    run(
      finishShopping(db, activeList.id, new Date(), new Set(filtered.visible.map((v) => v.id))).then((ids) => {
        if (!ids.length) return;
        if (pantryVisible) {
          const bought: BoughtEntry[] = [];
          const seen = new Set<string>();
          for (const id of ids) {
            const v = before.get(id);
            if (!v?.item || seen.has(v.item.id)) continue;
            seen.add(v.item.id);
            bought.push({ entryId: v.id, itemId: v.item.id, name: v.name, quantity: v.quantity, unit: v.unit });
          }
          setRestockOffer(bought.length ? { listId: activeList.id, entries: bought } : null);
        }
        toast(ids.length === 1 ? t('shopping.finished.one') : t('shopping.finished.many', { count: ids.length }), {
          duration: UNDO_MS,
          action: {
            label: t('common.undo'),
            onClick: () => {
              setRestockOffer(null);
              setRestocking(null);
              run(restoreEntries(db, ids), 'Rückgängig');
            },
          },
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
    const names = lists?.filter((l) => ids.includes(l.id)).map((l) => l.name) ?? [];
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

  // ---- Darstellung ----

  const restockNotice =
    restockOffer && pantryVisible && restockOffer.listId === activeList?.id ? (
      <RestockOffer
        count={restockOffer.entries.length}
        onChoose={() => {
          setRestocking(restockOffer.entries);
          setRestockOffer(null);
        }}
        onDismiss={() => setRestockOffer(null)}
      />
    ) : null;

  const dialogs = (
    <>
      <RestockSheet entries={restocking} onClose={() => setRestocking(null)} />
      <EntryEditSheet
        entry={editing}
        categories={categories}
        stores={stores}
        priorities={info}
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
        onNew={
          readOnly
            ? undefined
            : () => {
                setOverview({ open: false, select: false });
                setNameDialog('create');
              }
        }
        onDelete={readOnly ? undefined : handleDeleteLists}
      />
    </>
  );

  if (isManageView(view) && !readOnly) {
    return <ManageView view={view as ManageViewName} onBack={() => leave('ansicht')} />;
  }

  const resetFilter = () => setFilter(NO_FILTER);

  if (shopping && activeList) {
    return (
      <>
        <ShoppingMode
          listName={activeList.name}
          groups={groups}
          checked={checked}
          onToggle={readOnly ? blocked : handleToggle}
          onFinish={readOnly ? blocked : handleFinish}
          onExit={() => leave('modus')}
          filters={<FilterBar filter={filter} onChange={setFilter} priorities={info.list} stores={stores} />}
          notice={restockNotice}
          hiddenOpen={hiddenOpen}
          onResetFilter={resetFilter}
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
          action={readOnly ? undefined : <Button onClick={() => setNameDialog('create')}>{t('shopping.list.new')}</Button>}
        />
        {dialogs}
      </>
    );
  }

  const isEmpty = allGroups.length === 0 && checkedEntries(views).length === 0;
  const selection = selecting ? { selected, onSelect: toggleSelected } : undefined;

  return (
    <div className="lg:grid lg:grid-cols-[15rem_minmax(0,1fr)] lg:gap-8">
      <aside className="pb-4 lg:sticky lg:top-6 lg:self-start lg:pt-14 lg:pb-0">
        <ListPickerButton list={activeList} total={lists.length} onOpen={() => setOverview({ open: true, select: false })} />
        <ListSwitcher
          lists={lists}
          activeId={activeList.id}
          openCounts={openCounts}
          onSelect={(id) => updateParams({ liste: id })}
          onNew={readOnly ? undefined : () => setNameDialog('create')}
          onManage={readOnly ? undefined : () => setOverview({ open: true, select: true })}
        />
      </aside>

      <div className="min-w-0 max-w-2xl">
        {sorting ? (
          <>
            <PageHeader
              title={t('shopping.sort.title')}
              actions={<Button onClick={() => leave('modus')}>{t('shopping.sort.done')}</Button>}
            />
            <p className="pb-5 text-muted-foreground">{t('shopping.sort.hint')}</p>
            <SortEntries
              groups={allGroups}
              onMoveCategory={(ids) => run(reorderCategories(db, householdId, ids), 'Reihenfolge speichern')}
              onMoveItems={(categoryId, itemIds) => run(reorderItems(db, householdId, categoryId, itemIds), 'Reihenfolge speichern')}
            />
          </>
        ) : (
          <>
            <PageHeader
              title={activeList.name}
              actions={
                selecting || readOnly ? null : (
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
                        <DropdownMenuItem disabled={isEmpty} onSelect={startSelecting}>
                          <ListChecks />
                          {t('shopping.select.start')}
                        </DropdownMenuItem>
                        <DropdownMenuItem disabled={allGroups.length === 0} onSelect={() => updateParams({ modus: 'sortieren' })}>
                          <ArrowUpDown />
                          {t('shopping.sort.start')}
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem onSelect={() => updateParams({ ansicht: 'kategorien' })}>
                          <Tags />
                          {t('shopping.categories.manage')}
                        </DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => updateParams({ ansicht: 'geschaefte' })}>
                          <Store />
                          {t('shopping.stores.manage')}
                        </DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => updateParams({ ansicht: 'prioritaeten' })}>
                          <Flag />
                          {t('shopping.priorities.manage')}
                        </DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => updateParams({ ansicht: 'artikel' })}>
                          <Package />
                          {t('shopping.items.manage')}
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
                )
              }
            />

            {restockNotice ? <div className="pb-4">{restockNotice}</div> : null}

            {selecting ? (
              <div className="sticky top-0 z-10 -mx-4 flex flex-wrap items-center gap-2 border-b border-border bg-background/95 px-4 pt-2 pb-3 backdrop-blur md:static md:mx-0 md:border-0 md:bg-transparent md:px-0 md:pt-0 md:backdrop-blur-none">
                <p className="min-w-0 flex-1 basis-40 font-semibold" aria-live="polite">
                  {selectedIds.length ? t('shopping.select.count', { count: selectedIds.length }) : t('shopping.select.hint')}
                </p>
                <div className="ml-auto flex flex-wrap justify-end gap-2">
                  <Button variant="ghost" onClick={() => setSelected(new Set(filtered.visible.map((v) => v.id)))}>
                    {t('shopping.select.all')}
                  </Button>
                  <Button variant="outline" onClick={stopSelecting}>
                    {t('common.cancel')}
                  </Button>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="outline" disabled={selectedIds.length === 0}>
                        <Flag />
                        {t('shopping.select.priority')}
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      {info.list.map((p) => {
                        const Icon = priorityIcon(p.icon);
                        return (
                          <DropdownMenuItem key={p.id} onSelect={() => handlePrioritySelected(p.id, p.name)}>
                            <Icon className={colorClasses(p.color).text} />
                            {p.name}
                          </DropdownMenuItem>
                        );
                      })}
                    </DropdownMenuContent>
                  </DropdownMenu>
                  <Button variant="destructive" disabled={selectedIds.length === 0} onClick={handleRemoveSelected}>
                    <Trash2 />
                    {t('shopping.select.remove')}
                  </Button>
                </div>
              </div>
            ) : (
              <div className="sticky top-0 z-10 -mx-4 bg-background/95 px-4 pt-2 pb-4 backdrop-blur md:static md:mx-0 md:bg-transparent md:px-0 md:pt-0 md:backdrop-blur-none">
                {readOnly ? (
                  <ReadOnlyNotice householdName={householdName} />
                ) : (
                  <AddItemBar items={items} openItemIds={openItemIds} texts={ADD_TEXTS} onAdd={handleAdd} />
                )}
              </div>
            )}

            <div className="flex flex-col gap-6 pt-2">
              {isEmpty ? (
                <EmptyState
                  icon={ShoppingBasket}
                  accent="shopping"
                  title={t('shopping.empty.title')}
                  text={readOnly ? t('guest.emptyText') : t('shopping.empty.text')}
                />
              ) : (
                <>
                  {stores.length ? (
                    <div className="flex flex-col gap-3">
                      <FilterBar filter={filter} onChange={setFilter} stores={stores} />
                      <HiddenHint hidden={hiddenOpen} onReset={() => setFilter({ ...filter, stores: null })} />
                    </div>
                  ) : null}
                  <EntryGroups
                    groups={groups}
                    onToggle={readOnly ? blocked : handleToggle}
                    onEdit={readOnly ? blocked : setEditing}
                    selection={selection}
                  />
                  <CheckedEntries
                    entries={checked}
                    onFinish={readOnly ? blocked : handleFinish}
                    onToggle={readOnly ? blocked : handleToggle}
                    onEdit={readOnly ? blocked : setEditing}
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
