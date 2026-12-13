import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { toast } from 'sonner';
import { Ellipsis, Pencil, ShoppingBasket, ShoppingCart, Trash2 } from 'lucide-react';
import type { QuickInput } from '@/shared/catalog/quickInput';
import { setItemFavorite } from '@/shared/catalog/repository';
import { reportError, toUserMessage } from '@/shared/errors/errors';
import { t } from '@/shared/i18n';
import { useData } from '@/shared/sync/DataProvider';
import { Button } from '@/shared/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/shared/ui/dropdown-menu';
import { EmptyState } from '@/shared/ui/empty-state';
import { LoadingScreen } from '@/shared/ui/loading-screen';
import { PageHeader } from '@/shared/ui/page-header';
import { AddItemBar } from '../components/AddItemBar';
import { EntryEditSheet } from '../components/EntryEditSheet';
import { CheckedEntries, EntryGroups } from '../components/EntryGroups';
import { ListNameDialog } from '../components/ListNameDialog';
import { ListSwitcher } from '../components/ListSwitcher';
import { ShoppingMode } from '../components/ShoppingMode';
import { checkedEntries, groupOpenEntries, toEntryViews, type EntryView } from '../data/grouping';
import { useCategories, useEntries, useItems, useLists, useShoppingSetup } from '../data/hooks';
import {
  addToList,
  createList,
  deleteList,
  finishShopping,
  removeEntry,
  renameList,
  restoreEntries,
  restoreList,
  setChecked,
  updateEntry,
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

export default function ShoppingPage() {
  const ready = useShoppingSetup();
  const { db, userId, householdId } = useData();
  const ctx = { userId, householdId };
  const lists = useLists();
  const entries = useEntries();
  const items = useItems();
  const categories = useCategories();
  const [params, setParams] = useSearchParams();
  const [editing, setEditing] = useState<EntryView | null>(null);
  const [nameDialog, setNameDialog] = useState<'create' | 'rename' | null>(null);

  const activeList = useMemo(() => {
    if (!lists?.length) return null;
    return lists.find((l) => l.id === params.get('liste')) ?? lists[0]!;
  }, [lists, params]);
  const shopping = params.get('modus') === 'einkaufen' && activeList !== null;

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
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        for (const [key, value] of Object.entries(patch)) {
          if (value === null) next.delete(key);
          else next.set(key, value);
        }
        return next;
      },
      { replace: !('modus' in patch) },
    );
  }

  // ---- Aktionen ----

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

  async function handleSave(entry: EntryView, patch: EntryPatch, favorite: boolean) {
    try {
      await updateEntry(db, entry.id, patch);
      if (entry.item && entry.item.is_favorite !== favorite) await setItemFavorite(db, entry.item.id, favorite);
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
    </>
  );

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

  return (
    <div className="lg:grid lg:grid-cols-[15rem_minmax(0,1fr)] lg:gap-8">
      <aside className="pb-4 lg:sticky lg:top-6 lg:self-start lg:pt-14 lg:pb-0">
        <ListSwitcher
          lists={lists}
          activeId={activeList.id}
          openCounts={openCounts}
          onSelect={(id) => updateParams({ liste: id })}
          onNew={() => setNameDialog('create')}
        />
      </aside>

      <div className="min-w-0 max-w-2xl">
        <PageHeader
          title={activeList.name}
          actions={
            <>
              <Button
                className="bg-mod-shopping text-on-accent hover:bg-mod-shopping/90"
                disabled={groups.length === 0 && checked.length === 0}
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
          }
        />

        <div className="sticky top-0 z-10 -mx-4 bg-background/95 px-4 pt-2 pb-4 backdrop-blur md:static md:mx-0 md:bg-transparent md:px-0 md:pt-0 md:backdrop-blur-none">
          <AddItemBar items={items} openItemIds={openItemIds} onAdd={handleAdd} />
        </div>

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
              <EntryGroups groups={groups} onToggle={handleToggle} onEdit={setEditing} />
              <CheckedEntries entries={checked} onFinish={handleFinish} onToggle={handleToggle} onEdit={setEditing} />
            </>
          )}
        </div>
      </div>
      {dialogs}
    </div>
  );
}
