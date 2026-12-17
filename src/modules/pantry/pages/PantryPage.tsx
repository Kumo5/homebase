import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router';
import { toast } from 'sonner';
import { AlarmClock, Check, MapPinOff, Refrigerator, ShoppingCart, Warehouse } from 'lucide-react';
import { setItemCategory } from '@/shared/catalog/repository';
import { effectiveList, lastUsedListId, putOnList, undoPutOnList, useShoppingLists } from '@/modules/shopping/api';
import { AddItemBar, type AddItemTexts } from '@/shared/catalog/AddItemBar';
import { findDuplicateName } from '@/shared/catalog/manage';
import type { QuickInput } from '@/shared/catalog/quickInput';
import { formatQuantity } from '@/shared/catalog/units';
import { reportError, toUserMessage } from '@/shared/errors/errors';
import { t } from '@/shared/i18n';
import { cn } from '@/shared/lib/utils';
import { useData } from '@/shared/sync/DataProvider';
import { Button } from '@/shared/ui/button';
import { EmptyState } from '@/shared/ui/empty-state';
import { LoadingScreen } from '@/shared/ui/loading-screen';
import { PageHeader } from '@/shared/ui/page-header';
import { SortableManager } from '@/shared/ui/sortable-manager';
import { LocationDialog } from '../components/LocationDialog';
import { locationIcon } from '../components/pantryStyle';
import { BuyAgainDialog } from '../components/BuyAgainDialog';
import { MinimumSheet, type MinimumTarget } from '../components/MinimumSheet';
import { StockEditSheet, type ItemChanges, type SheetData } from '../components/StockEditSheet';
import { StockItem } from '../components/StockItem';
import { useCatalogItems, useCategories, useLocations, useMinimums, usePantrySetup, useStock, useStockRepair, useToday } from '../data/hooks';
import { minimumFor, removeMinimum, setMinimum, undoRestockAdditions, withRestockCheck, type MinimumInput, type RestockAddition } from '../data/minimums';
import {
  addStock,
  createLocation,
  deleteLocation,
  renameLocation,
  reorderLocations,
  restoreLocation,
  restoreStock,
  takeOne,
  updateStock,
  markUsedUp,
  type StockPatch,
} from '../data/repository';
import type { LocationRow, StockRow } from '../data/tables';
import { belowMinimum, groupStock, toStockViews, type BelowView, type StockView } from '../data/views';

const UNDO_MS = 6000;
/** Im Vorrat ist nichts „schon auf der Liste“: jeder Kauf ist ein eigener Posten */
const NO_OPEN_ITEMS: ReadonlySet<string> = new Set();
const ADD_ACCENT = { text: 'text-mod-pantry', fill: 'fill-mod-pantry' };

const ADD_TEXTS: AddItemTexts = {
  label: 'pantry.add.label',
  placeholder: 'pantry.add.placeholder',
  submit: 'pantry.add.submit',
  suggestions: 'pantry.suggestions',
  newItem: 'pantry.add.new',
  favorites: 'pantry.favorites',
  favoriteAdd: 'pantry.favorites.add',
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
 * Vorrat (Phase 4a). Ansichten über die Adresse:
 * - `ort=<id>` bzw. `ort=ohne`: nur dieser Lagerort; neue Posten landen dort
 * - `filter=bald`: nur was abgelaufen ist oder in höchstens 3 Tagen abläuft
 * - `filter=nachkaufen`: alle Artikel unter Mindestbestand (auch ohne Posten)
 * - `ansicht=lagerorte`: Lagerorte verwalten (eigener Schritt im Verlauf)
 * - `posten=<id>` (von der Startseiten-Kachel): öffnet einmalig diesen Posten und verschwindet dann aus der Adresse
 */
export default function PantryPage() {
  const ready = usePantrySetup();
  const { db, userId, householdId } = useData();
  const locations = useLocations();
  const stock = useStock();
  const items = useCatalogItems();
  const minimums = useMinimums();
  const categories = useCategories();
  const lists = useShoppingLists();
  const today = useToday();
  useStockRepair(stock, items, minimums);
  const [params, setParams] = useSearchParams();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [buyAgain, setBuyAgain] = useState<{ names: string[]; listId: string; itemName: string } | null>(null);
  const [minimumTarget, setMinimumTarget] = useState<MinimumTarget | null>(null);

  const views = useMemo(() => toStockViews(stock ?? [], items ?? [], today), [stock, items, today]);
  const locationParam = params.get('ort');
  const filterLocation =
    locationParam === 'ohne' ? 'none' : locations?.some((l) => l.id === locationParam) ? locationParam : null;
  const expiring = params.get('filter') === 'bald';
  const restockFilter = params.get('filter') === 'nachkaufen';
  // Posten mit dem gültigen Artikel (nach einem Umbenennen zählen sie schon vor der Reparatur zum neuen)
  const resolvedStock = useMemo(() => views.map((v) => ({ ...v, item_id: v.itemId })), [views]);
  const below = useMemo(() => belowMinimum(minimums ?? [], resolvedStock, items ?? []), [minimums, resolvedStock, items]);
  const groups = useMemo(
    () => groupStock(views, locations ?? [], { location: filterLocation, expiring }, today),
    [views, locations, filterLocation, expiring, today],
  );
  const hasLoose = useMemo(() => {
    const active = new Set((locations ?? []).map((l) => l.id));
    return views.some((v) => !v.location_id || !active.has(v.location_id));
  }, [views, locations]);
  const editing = views.find((v) => v.id === editingId) ?? null;

  // Einmaliger Auftrag aus der Adresse (Startseiten-Kachel): Posten öffnen, ohne neuen Verlaufsschritt entfernen
  const stockLoaded = ready && stock !== undefined;
  useEffect(() => {
    if (!stockLoaded) return;
    const id = params.get('posten');
    if (!id) return;
    setEditingId(id);
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.delete('posten');
        return next;
      },
      { replace: true },
    );
  }, [stockLoaded, params, setParams]);

  if (!ready || !locations || !stock || !items || !minimums || !categories || !lists) return <LoadingScreen label={t('pantry.preparing')} />;
  const ctx = { userId, householdId };

  function updateParams(patch: Record<string, string | null>, push = false) {
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        for (const [key, value] of Object.entries(patch)) {
          if (value === null) next.delete(key);
          else next.set(key, value);
        }
        return next;
      },
      { replace: !push },
    );
  }

  if (params.get('ansicht') === 'lagerorte') {
    return (
      <LocationsView
        locations={locations}
        onBack={() => {
          if (window.history.state?.idx > 0) window.history.back();
          else updateParams({ ansicht: null });
        }}
      />
    );
  }

  const targetLocation = filterLocation === 'none' ? null : filterLocation;
  const targetName = targetLocation ? locations.find((l) => l.id === targetLocation)?.name : null;

  async function handleAdd(input: QuickInput) {
    try {
      const result = await addStock(db, { userId, householdId }, input, filterLocation === null ? undefined : targetLocation);
      if (!result) return;
      const place = locations?.find((l) => l.id === result.stock.location_id)?.name ?? t('pantry.location.none');
      toast(t('pantry.added', { name: result.item.name, location: place }), {
        duration: UNDO_MS,
        action: { label: t('pantry.added.details'), onClick: () => setEditingId(result.stock.id) },
      });
    } catch (error) {
      showError(error, 'Vorrat hinzufügen');
      throw error;
    }
  }

  /** Meldung, wenn etwas unter den Mindestbestand gefallen und deshalb auf eine Liste gekommen ist */
  function showAdded(added: readonly RestockAddition[]) {
    if (!added.length) return;
    const text =
      added.length === 1
        ? t('pantry.minimum.added', { name: added[0]!.itemName, list: added[0]!.listName })
        : t('pantry.minimum.addedMany', { count: added.length });
    toast(text, {
      duration: UNDO_MS,
      action: { label: t('common.undo'), onClick: () => run(undoRestockAdditions(db, added), 'Rückgängig') },
    });
  }

  function showUsedUp(previous: Pick<StockRow, 'id' | 'quantity'>, name: string) {
    toast(t('pantry.usedUp', { name }), {
      duration: UNDO_MS,
      action: { label: t('common.undo'), onClick: () => run(restoreStock(db, previous), 'Rückgängig') },
    });
  }

  function handleTakeOne(view: StockView) {
    run(
      withRestockCheck(db, ctx, [view.itemId], () => takeOne(db, view.id)).then(({ result, added }) => {
        showAdded(added);
        if (!result) return;
        if (result.status === 'usedUp') return showUsedUp(result.previous, view.name);
        const rest = formatQuantity(Math.round((result.previous.quantity! - 1) * 1000) / 1000, result.previous.unit);
        toast(t('pantry.taken', { name: view.name, amount: rest }), {
          duration: UNDO_MS,
          action: { label: t('common.undo'), onClick: () => run(restoreStock(db, result.previous), 'Rückgängig') },
        });
      }),
      'Vorrat verbrauchen',
    );
  }

  function handleUseUp(view: StockView) {
    setEditingId(null);
    run(
      withRestockCheck(db, ctx, [view.itemId], () => markUsedUp(db, view.id)).then(({ added }) => {
        showUsedUp(view, view.name);
        showAdded(added);
      }),
      'Vorrat aufbrauchen',
    );
  }

  async function handleSave(view: StockView, patch: StockPatch, changes: ItemChanges) {
    try {
      const { added } = await withRestockCheck(db, ctx, [view.itemId], async () => {
        await updateStock(db, view.id, patch);
        if (changes.categoryId !== undefined) await setItemCategory(db, view.itemId, changes.categoryId);
        if (changes.minimum?.kind === 'set') await setMinimum(db, ctx, view.itemId, changes.minimum.input);
        if (changes.minimum?.kind === 'remove') await removeMinimum(db, householdId, view.itemId);
      });
      setEditingId(null);
      showAdded(added);
    } catch (error) {
      showError(error, 'Vorrat speichern');
    }
  }

  async function handleMinimumSave(target: MinimumTarget, input: MinimumInput | null) {
    try {
      const { added } = await withRestockCheck(db, ctx, [target.itemId], async () => {
        if (input) await setMinimum(db, ctx, target.itemId, input);
        else await removeMinimum(db, householdId, target.itemId);
      });
      setMinimumTarget(null);
      showAdded(added);
    } catch (error) {
      showError(error, 'Mindestbestand speichern');
    }
  }

  /** „Nachkaufen“: Liste vorbelegen mit der Ziel-Liste des Mindestbestands, sonst der zuletzt benutzten */
  function openBuyAgain(itemId: string, name: string) {
    run(
      (async () => {
        const minimum = await minimumFor(db, householdId, itemId);
        const wanted = minimum ? effectiveList(lists ?? [], minimum.target_list_id)?.id : null;
        const listId = wanted ?? (await lastUsedListId(db, householdId)) ?? '';
        setBuyAgain({ names: [name], listId, itemName: name });
      })(),
      'Nachkaufen vorbereiten',
    );
  }

  async function confirmBuyAgain(listId: string) {
    if (!buyAgain) return;
    try {
      const result = await putOnList(db, ctx, buyAgain.itemName, listId || null);
      setBuyAgain(null);
      if (!result) return;
      if (result.status === 'exists') {
        toast(t('pantry.buyAgain.exists', { name: buyAgain.itemName, list: result.listName }));
        return;
      }
      toast(t('pantry.minimum.added', { name: buyAgain.itemName, list: result.listName }), {
        duration: UNDO_MS,
        action: { label: t('common.undo'), onClick: () => run(undoPutOnList(db, result.entryId), 'Rückgängig') },
      });
    } catch (error) {
      showError(error, 'Nachkaufen');
    }
  }

  const sheetData: SheetData = { locations, categories, lists, minimums, stock: resolvedStock };
  // Leer = kein Posten. Die Filter bleiben trotzdem da, wenn etwas unter Mindestbestand liegt (Chip „Nachkaufen“).
  const empty = views.length === 0;
  const showFilters = !empty || below.length > 0;

  return (
    <div className="flex max-w-2xl flex-col gap-4">
      {/* Wie im Einkauf: eigene Zeile über dem Titel, damit rechts oben Platz für das Sync-Symbol bleibt */}
      <div className="flex">
        <Button variant="outline" className="rounded-full" onClick={() => updateParams({ ansicht: 'lagerorte' }, true)}>
          <Warehouse />
          {t('pantry.locations.manage')}
        </Button>
      </div>
      <PageHeader title={t('module.pantry')} />

      <div className="flex flex-col gap-2">
        <AddItemBar items={items} openItemIds={NO_OPEN_ITEMS} texts={ADD_TEXTS} accent={ADD_ACCENT} onAdd={handleAdd} />
        <p className="px-1 text-sm text-muted-foreground">
          {filterLocation === null
            ? t('pantry.add.auto')
            : t('pantry.add.into', { location: targetName ?? t('pantry.location.none') })}
        </p>
      </div>

      {showFilters ? (
        <div className="flex flex-col gap-2">
          <div role="group" aria-label={t('pantry.filter.label')} className="-mx-4 scrollbar-none flex gap-2 overflow-x-auto px-4 pb-1 md:mx-0 md:flex-wrap md:px-0">
            <Chip active={expiring} onClick={() => updateParams({ filter: expiring ? null : 'bald' })}>
              {expiring ? null : <AlarmClock aria-hidden className="size-4 text-prio-orange" />}
              {t('pantry.filter.expiring')}
            </Chip>
            <Chip active={restockFilter} onClick={() => updateParams({ filter: restockFilter ? null : 'nachkaufen' })}>
              {restockFilter ? null : <ShoppingCart aria-hidden className="size-4 text-mod-pantry" />}
              {t('pantry.filter.restock')}
            </Chip>
          </div>
          {restockFilter || empty ? null : (
            <div role="group" aria-label={t('pantry.filter.location')} className="-mx-4 scrollbar-none flex gap-2 overflow-x-auto px-4 pb-1 md:mx-0 md:flex-wrap md:px-0">
              <Chip active={filterLocation === null} onClick={() => updateParams({ ort: null })}>
                {t('pantry.filter.allLocations')}
              </Chip>
              {locations.map((l) => {
                const Icon = locationIcon(l.icon);
                const active = filterLocation === l.id;
                return (
                  <Chip key={l.id} active={active} onClick={() => updateParams({ ort: active ? null : l.id })}>
                    {active ? null : <Icon aria-hidden className="size-4 text-mod-pantry" />}
                    {l.name}
                  </Chip>
                );
              })}
              {hasLoose ? (
                <Chip active={filterLocation === 'none'} onClick={() => updateParams({ ort: filterLocation === 'none' ? null : 'ohne' })}>
                  {filterLocation === 'none' ? null : <MapPinOff aria-hidden className="size-4 text-muted-foreground" />}
                  {t('pantry.location.none')}
                </Chip>
              ) : null}
            </div>
          )}
        </div>
      ) : null}

      {restockFilter ? (
        <BelowSection
          rows={below}
          onEdit={(row) => setMinimumTarget({ itemId: row.itemId, name: row.name, minimum: row.minimum })}
          onBuyAgain={(row) => openBuyAgain(row.itemId, row.name)}
        />
      ) : empty ? (
        <EmptyState icon={Refrigerator} accent="pantry" title={t('pantry.empty.title')} text={t('pantry.empty.text')} />
      ) : groups.length === 0 ? (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl bg-muted px-4 py-3" role="status">
          <p className="flex-1 basis-48 text-muted-foreground">
            {expiring ? t('pantry.filter.nothingExpiring') : t('pantry.filter.nothing')}
          </p>
          <Button variant="ghost" className="-mr-2" onClick={() => updateParams({ ort: null, filter: null })}>
            {t('pantry.filter.reset')}
          </Button>
        </div>
      ) : (
        groups.map((group) => (
          <StockGroupSection
            key={group.location?.id ?? 'ohne'}
            location={group.location}
            rows={group.rows}
            today={today}
            onEdit={(v) => setEditingId(v.id)}
            onTakeOne={handleTakeOne}
            onBuyAgain={(v) => openBuyAgain(v.itemId, v.name)}
          />
        ))
      )}

      <StockEditSheet
        view={editing}
        data={sheetData}
        onClose={() => setEditingId(null)}
        onSave={handleSave}
        onUseUp={handleUseUp}
      />
      <MinimumSheet
        target={minimumTarget}
        lists={lists}
        stock={stock}
        onClose={() => setMinimumTarget(null)}
        onSave={handleMinimumSave}
      />
      <BuyAgainDialog request={buyAgain} lists={lists} onClose={() => setBuyAgain(null)} onConfirm={confirmBuyAgain} />
    </div>
  );
}

function StockGroupSection({
  location,
  rows,
  today,
  onEdit,
  onTakeOne,
  onBuyAgain,
}: {
  location: LocationRow | null;
  rows: StockView[];
  today: string;
  onEdit: (view: StockView) => void;
  onTakeOne: (view: StockView) => void;
  onBuyAgain: (view: StockView) => void;
}) {
  const Icon = location ? locationIcon(location.icon) : MapPinOff;
  const title = location?.name ?? t('pantry.location.none');
  const headingId = `lagerort-${location?.id ?? 'ohne'}`;
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-2">
      <h2 id={headingId} className="flex items-center gap-2 px-1 text-sm font-semibold text-muted-foreground">
        <Icon aria-hidden className="size-4 text-mod-pantry" />
        {title}
      </h2>
      <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">
        {rows.map((view) => (
          <StockItem key={view.id} view={view} today={today} onEdit={onEdit} onTakeOne={onTakeOne} onBuyAgain={onBuyAgain} />
        ))}
      </ul>
    </section>
  );
}

/** Filter „Nachkaufen“: Artikel unter Mindestbestand, antippen = Mindestbestand bearbeiten */
function BelowSection({
  rows,
  onEdit,
  onBuyAgain,
}: {
  rows: BelowView[];
  onEdit: (row: BelowView) => void;
  onBuyAgain: (row: BelowView) => void;
}) {
  if (!rows.length) {
    return (
      <p className="rounded-xl bg-muted px-4 py-3 text-muted-foreground" role="status">
        {t('pantry.filter.nothingBelow')}
      </p>
    );
  }
  return (
    <section aria-labelledby="vorrat-nachkaufen" className="flex flex-col gap-2">
      <h2 id="vorrat-nachkaufen" className="flex items-center gap-2 px-1 text-sm font-semibold text-muted-foreground">
        <ShoppingCart aria-hidden className="size-4 text-mod-pantry" />
        {t('pantry.filter.restockTitle')}
      </h2>
      <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">
        {rows.map((row) => (
          <li key={row.itemId} className="flex items-center">
            <button
              type="button"
              onClick={() => onEdit(row)}
              className="flex min-h-14 min-w-0 flex-1 items-center gap-3 py-2 pr-2 pl-3 text-left transition-colors hover:bg-muted focus-visible:bg-muted focus-visible:outline-none"
            >
              <span className="min-w-0 flex-1">
                <span className="block break-words">
                  {row.name}
                  <span className="sr-only">, {t('pantry.minimum.editHint')}</span>
                </span>
                <span className="block text-sm text-muted-foreground">{t('pantry.minimum.counted', { have: row.have, need: row.need })}</span>
              </span>
            </button>
            <button
              type="button"
              onClick={() => onBuyAgain(row)}
              aria-label={t('pantry.stock.buyAgain', { name: row.name })}
              className="mr-1 flex size-11 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
            >
              <ShoppingCart aria-hidden className="size-5" />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        'inline-flex h-11 shrink-0 items-center gap-1.5 rounded-full border px-4 text-[15px] font-medium transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none',
        active ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card hover:bg-muted',
      )}
    >
      {active ? <Check aria-hidden className="size-4" /> : null}
      {children}
    </button>
  );
}

/** Lagerorte verwalten: anlegen, umbenennen, sortieren, löschen (Posten erscheinen dann unter „Ohne Lagerort“) */
function LocationsView({ locations, onBack }: { locations: LocationRow[]; onBack: () => void }) {
  const { db, userId, householdId } = useData();
  const [dialog, setDialog] = useState<{ open: boolean; location: LocationRow | null }>({ open: false, location: null });
  const rows = useMemo(
    () =>
      locations.map((l) => {
        const Icon = locationIcon(l.icon);
        return {
          id: l.id,
          name: l.name,
          leading: <Icon aria-hidden className="size-5 shrink-0 text-mod-pantry" />,
          editLabel: t('pantry.locations.edit', { name: l.name }),
        };
      }),
    [locations],
  );

  async function submit(name: string) {
    try {
      if (dialog.location) await renameLocation(db, dialog.location.id, name);
      else await createLocation(db, { userId, householdId }, name);
      setDialog({ open: false, location: null });
    } catch (error) {
      showError(error, 'Lagerort speichern');
    }
  }

  function remove() {
    const location = dialog.location;
    if (!location) return;
    setDialog({ open: false, location: null });
    run(
      deleteLocation(db, location.id).then(() =>
        toast(t('pantry.locations.deleted', { name: location.name }), {
          duration: UNDO_MS,
          action: { label: t('common.undo'), onClick: () => run(restoreLocation(db, location.id), 'Rückgängig') },
        }),
      ),
      'Lagerort löschen',
    );
  }

  return (
    <>
      <SortableManager
        backLabel={t('pantry.locations.back')}
        title={t('pantry.locations.title')}
        hint={t('pantry.locations.hint')}
        newLabel={t('pantry.locations.new')}
        empty={t('pantry.locations.empty')}
        rows={rows}
        onBack={onBack}
        onNew={() => setDialog({ open: true, location: null })}
        onEdit={(id) => setDialog({ open: true, location: locations.find((l) => l.id === id) ?? null })}
        onReorder={(ids) => run(reorderLocations(db, householdId, ids), 'Reihenfolge speichern')}
      />
      <LocationDialog
        open={dialog.open}
        location={dialog.location}
        isDuplicate={(name) => Boolean(findDuplicateName(locations, name, dialog.location?.id))}
        onOpenChange={(open) => !open && setDialog({ open: false, location: null })}
        onSubmit={submit}
        onDelete={remove}
      />
    </>
  );
}
