import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { toast } from 'sonner';
import { AlarmClock, Ellipsis, ListChecks, PackageCheck, Pencil, Refrigerator, Search, ShoppingCart, Trash2, Warehouse, X } from 'lucide-react';
import {
  effectiveList,
  lastUsedListId,
  renameCatalogItem,
  useShoppingLists,
  type ListAmount,
} from '@/modules/shopping/api';
import { AddItemBar, type AddItemTexts } from '@/shared/catalog/AddItemBar';
import { findDuplicateName } from '@/shared/catalog/manage';
import type { QuickInput } from '@/shared/catalog/quickInput';
import { setItemCategory, setItemShelfLife } from '@/shared/catalog/repository';
import { formatQuantity } from '@/shared/catalog/units';
import { reportError, toUserMessage } from '@/shared/errors/errors';
import { showImageToast } from '@/shared/files/imageToast';
import { ImageZoomButton } from '@/shared/files/ImageZoomButton';
import { applyImageDraft } from '@/shared/files/store';
import type { ImageDraft } from '@/shared/files/types';
import { t } from '@/shared/i18n';
import { formatDateTime } from '@/shared/i18n/format';
import { cn } from '@/shared/lib/utils';
import { useData } from '@/shared/sync/DataProvider';
import { Button } from '@/shared/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/shared/ui/dropdown-menu';
import { EmptyState } from '@/shared/ui/empty-state';
import { ReadOnlyNotice } from '@/shared/ui/read-only-notice';
import { LoadingScreen } from '@/shared/ui/loading-screen';
import { PageHeader } from '@/shared/ui/page-header';
import { BuyAgainDialog, type BuyAgainRequest } from '../components/BuyAgainDialog';
import { LocationDialog } from '../components/LocationDialog';
import {
  allViews,
  LocationOverviewSheet,
  LocationPickerButton,
  LocationSwitcher,
  viewKey,
  viewName,
  type LocationView,
} from '../components/LocationPicker';
import { MinimumSheet, type MinimumTarget } from '../components/MinimumSheet';
import { selectClass } from '../components/MinimumFields';
import { MoveDialog } from '../components/MoveDialog';
import { isFreezer, StockEditSheet, type ItemChanges, type SheetData } from '../components/StockEditSheet';
import { BelowSection, Chip, StockGroupSection } from '../components/StockGroups';
import { useCatalogItems, useCategories, useLocations, useMinimums, usePantrySetup, useStock, useStockRepair, useToday } from '../data/hooks';
import {
  buyAgainItems,
  minimumFor,
  removeMinimum,
  repairMergedMinimums,
  setMinimum,
  suggestedRestockAmount,
  undoRestockAdditions,
  withRestockCheck,
  addStockWithRestockCheck,
  type MinimumInput,
  type RestockAddition,
} from '../data/minimums';
import { usePantryPrefs } from '../data/prefs';
import {
  deleteLocation,
  markThrownAway,
  markUsedUp,
  markUsedUpMany,
  moveStocks,
  restoreLocation,
  restoreStock,
  restoreStockLocations,
  restoreStocks,
  saveLocation,
  takeOne,
  updateStock,
  type StockPatch,
} from '../data/repository';
import type { LocationRow, StockRow } from '../data/tables';
import {
  belowMinimum,
  groupStock,
  repairMergedStock,
  STOCK_SORTS,
  summarizeLocations,
  toStockViews,
  type LocationSummary,
  type StockSort,
  type StockView,
} from '../data/views';
import { LocationsView } from './LocationsView';
import { WasteView } from './WasteView';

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

const SORT_LABEL = {
  ablauf: 'pantry.sort.ablauf',
  name: 'pantry.sort.name',
  kategorie: 'pantry.sort.kategorie',
} as const;

/** Schreibfehler: technische Details in die Konsole, verständliche Meldung an die Person */
function showError(error: unknown, context: string) {
  reportError(error, context);
  toast.error(toUserMessage(error));
}

function run(task: Promise<unknown>, context: string) {
  task.catch((error: unknown) => showError(error, context));
}

/** „2 Packungen Milch“: Menge vor dem Namen, ohne Menge nur der Name */
function withAmount(a: Pick<RestockAddition, 'quantity' | 'unit' | 'itemName'>): string {
  return [formatQuantity(a.quantity, a.unit), a.itemName].filter(Boolean).join(' ');
}

/** Text für einen Artikel, der auf die Liste gekommen ist oder dessen Menge dort gestiegen ist */
function additionText(added: readonly RestockAddition[]): string {
  const first = added[0]!;
  if (added.length > 1) return t('pantry.minimum.addedMany', { count: added.length });
  return first.status === 'raised'
    ? t('pantry.minimum.raised', { name: withAmount(first), list: first.listName })
    : t('pantry.minimum.added', { name: withAmount(first), list: first.listName });
}

/**
 * Vorrat. Seit Phase 4c ist jeder Lagerort wie eine eigene Liste (Wunsch 2026-12-19). Ansichten über die Adresse:
 * - `ort=<id>`: nur dieser Lagerort; was man einträgt, landet dort
 * - `ort=alle`: alle Posten nach Lagerort; Neues landet, wo der Artikel zuletzt lag
 * - `ort=ohne`: Posten ohne Lagerort (nur wählbar, wenn es welche gibt)
 *   Ohne `ort`: der zuletzt gewählte Lagerort dieses Geräts, beim ersten Mal „Alle“.
 * - `filter=bald`: nur was abgelaufen ist oder in höchstens 3 Tagen abläuft
 * - `filter=nachkaufen` (nur „Alle“): alle Artikel unter Mindestbestand (auch ohne Posten)
 * - `ansicht=lagerorte`: Lagerorte verwalten (eigener Schritt im Verlauf)
 * - `ansicht=weggeworfen`: „Oft weggeworfen“ der letzten 90 Tage (4d, eigener Schritt im Verlauf)
 * - `lagerorte=alle` (von der Startseiten-Kachel, 4d): öffnet einmalig die Lagerort-Übersicht
 * - `posten=<id>`: öffnet einmalig diesen Posten; beide einmaligen Aufträge verschwinden danach aus der Adresse
 */
export default function PantryPage() {
  const ready = usePantrySetup();
  const { db, userId, householdId, canWrite, households } = useData();
  // Gäste sehen alles, ändern nichts (Phase 7b); putRow sperrt zusätzlich
  const readOnly = !canWrite;
  const householdName = households.find((h) => h.id === householdId)?.name ?? '';
  const blocked = () => toast(t('guest.readOnly'));
  const locations = useLocations();
  const stock = useStock();
  const items = useCatalogItems();
  const minimums = useMinimums();
  const categories = useCategories();
  const lists = useShoppingLists();
  const today = useToday();
  useStockRepair(stock, items, minimums);
  const [params, setParams] = useSearchParams();
  const [prefs, setPrefs] = usePantryPrefs(householdId);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [buyAgain, setBuyAgain] = useState<BuyAgainRequest | null>(null);
  const [minimumTarget, setMinimumTarget] = useState<MinimumTarget | null>(null);
  const [overviewOpen, setOverviewOpen] = useState(false);
  // Lagerort-Dialog: neu anlegen (location null) oder den gewählten bearbeiten (Name, Gesamtbild)
  const [locationDialog, setLocationDialog] = useState<{ open: boolean; location: LocationRow | null }>({
    open: false,
    location: null,
  });
  const [query, setQuery] = useState('');
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [moveOpen, setMoveOpen] = useState(false);

  const views = useMemo(() => toStockViews(stock ?? [], items ?? [], today), [stock, items, today]);
  // Posten mit dem gültigen Artikel (nach einem Umbenennen zählen sie schon vor der Reparatur zum neuen)
  const resolvedStock = useMemo(() => views.map((v) => ({ ...v, item_id: v.itemId })), [views]);
  const below = useMemo(() => belowMinimum(minimums ?? [], resolvedStock, items ?? []), [minimums, resolvedStock, items]);
  const summaries = useMemo(() => {
    const result = new Map<string, LocationSummary>();
    let all: LocationSummary = { count: 0, attention: false };
    for (const [key, value] of summarizeLocations(views, locations ?? [], today)) {
      result.set(key ?? 'ohne', value);
      all = { count: all.count + value.count, attention: all.attention || value.attention };
    }
    result.set('alle', all);
    return result;
  }, [views, locations, today]);
  const hasLoose = summaries.has('ohne');

  // Gewählte Ansicht: Adresse, sonst zuletzt gewählt (je Gerät), sonst „Alle“
  const wanted = params.get('ort') ?? prefs.ort ?? 'alle';
  const wantedLocation = locations?.find((l) => l.id === wanted);
  const view: LocationView = wantedLocation
    ? { kind: 'location', location: wantedLocation }
    : wanted === 'ohne' && hasLoose
      ? { kind: 'none' }
      : { kind: 'all' };
  const currentKey = viewKey(view);
  const filterParam = params.get('filter');
  const expiring = filterParam === 'bald';
  const restockFilter = filterParam === 'nachkaufen' && view.kind === 'all';
  const sort = prefs.sort;

  const groups = useMemo(
    () =>
      groupStock(
        views,
        locations ?? [],
        { location: currentKey === 'alle' ? null : currentKey === 'ohne' ? 'none' : currentKey, expiring, query },
        today,
        { sort, categories: categories ?? [] },
      ),
    [views, locations, currentKey, expiring, query, today, sort, categories],
  );
  const shownIds = useMemo(() => groups.flatMap((g) => g.rows.map((r) => r.id)), [groups]);
  const editing = views.find((v) => v.id === editingId) ?? null;

  // Einmalige Aufträge aus der Adresse (Startseiten-Kachel): Posten oder Lagerort-Übersicht öffnen, danach
  // ohne neuen Verlaufsschritt aus der Adresse entfernen
  const stockLoaded = ready && stock !== undefined;
  useEffect(() => {
    if (!stockLoaded) return;
    const id = params.get('posten');
    const overview = params.get('lagerorte') === 'alle';
    if (!id && !overview) return;
    if (id && !readOnly) setEditingId(id);
    if (overview) setOverviewOpen(true);
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.delete('posten');
        next.delete('lagerorte');
        return next;
      },
      { replace: true },
    );
  }, [stockLoaded, params, setParams]);

  if (!ready || !locations || !stock || !items || !minimums || !categories || !lists) {
    return <LoadingScreen label={t('pantry.preparing')} />;
  }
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

  function back(key: string) {
    if (window.history.state?.idx > 0) window.history.back();
    else updateParams({ [key]: null });
  }

  if (params.get('ansicht') === 'weggeworfen') {
    return <WasteView items={items} onBack={() => back('ansicht')} />;
  }

  if (params.get('ansicht') === 'lagerorte' && !readOnly) {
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

  // ---- Ansicht wechseln ----

  function selectView(next: LocationView) {
    const key = viewKey(next);
    setPrefs({ ort: key });
    // „Nachkaufen“ gibt es nur in „Alle“
    updateParams({ ort: key, ...(next.kind !== 'all' && filterParam === 'nachkaufen' ? { filter: null } : {}) });
    setOverviewOpen(false);
    stopSelecting();
  }

  function openManage() {
    setOverviewOpen(false);
    updateParams({ ansicht: 'lagerorte' }, true);
  }

  function openWaste() {
    updateParams({ ansicht: 'weggeworfen' }, true);
  }

  async function handleLocationSubmit(name: string, image: ImageDraft) {
    const existing = locationDialog.location;
    try {
      const { location, imageChange } = await saveLocation(db, ctx, existing, name, image);
      setLocationDialog({ open: false, location: null });
      if (!existing) selectView({ kind: 'location', location });
      showImageToast(db, imageChange, location.name, UNDO_MS);
    } catch (error) {
      showError(error, 'Lagerort speichern');
    }
  }

  // Den gerade gewählten Lagerort löschen (aus „Lagerort bearbeiten“): danach „Alle“ zeigen
  function handleLocationDelete() {
    const location = locationDialog.location;
    if (!location) return;
    setLocationDialog({ open: false, location: null });
    selectView({ kind: 'all' });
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

  // ---- Auswahl ----

  function startSelecting() {
    setSelected(new Set());
    setSelecting(true);
  }

  function stopSelecting() {
    setSelecting(false);
    setSelected(new Set());
  }

  function toggleSelected(row: StockView) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(row.id)) next.delete(row.id);
      else next.add(row.id);
      return next;
    });
  }

  // nur was gerade zu sehen ist (Suche oder Filter können Ausgewähltes ausblenden)
  const selectedViews = views.filter((v) => selected.has(v.id) && shownIds.includes(v.id));

  // ---- Meldungen ----

  function showAdded(added: readonly RestockAddition[]) {
    if (!added.length) return;
    toast(additionText(added), {
      duration: UNDO_MS,
      action: { label: t('common.undo'), onClick: () => run(undoRestockAdditions(db, added), 'Rückgängig') },
    });
  }

  function showUsedUp(previous: Pick<StockRow, 'id' | 'quantity'>, name: string, thrown = false) {
    toast(thrown ? t('pantry.thrownAway', { name }) : t('pantry.usedUp', { name }), {
      duration: UNDO_MS,
      action: { label: t('common.undo'), onClick: () => run(restoreStock(db, previous), 'Rückgängig') },
    });
  }

  // ---- Posten ----

  // Ein Lagerort gewählt: Neues landet dort. „Alle“: wo der Artikel zuletzt lag (sonst ohne Lagerort).
  const targetLocation = view.kind === 'location' ? view.location.id : view.kind === 'none' ? null : undefined;

  async function handleAdd(input: QuickInput) {
    try {
      const { result, added } = await addStockWithRestockCheck(db, ctx, input, targetLocation);
      if (!result) return;
      const place = locations?.find((l) => l.id === result.stock.location_id)?.name ?? t('pantry.location.none');
      toast(t('pantry.added', { name: result.item.name, location: place }), {
        duration: UNDO_MS,
        action: { label: t('pantry.added.details'), onClick: () => setEditingId(result.stock.id) },
      });
      showAdded(added);
    } catch (error) {
      showError(error, 'Vorrat hinzufügen');
      throw error;
    }
  }

  function handleTakeOne(row: StockView) {
    run(
      withRestockCheck(db, ctx, [row.itemId], () => takeOne(db, row.id)).then(({ result, added }) => {
        showAdded(added);
        if (!result) return;
        if (result.status === 'usedUp') return showUsedUp(result.previous, row.name);
        const rest = formatQuantity(Math.round((result.previous.quantity! - 1) * 1000) / 1000, result.previous.unit);
        toast(t('pantry.taken', { name: row.name, amount: rest }), {
          duration: UNDO_MS,
          action: { label: t('common.undo'), onClick: () => run(restoreStock(db, result.previous), 'Rückgängig') },
        });
      }),
      'Vorrat verbrauchen',
    );
  }

  function handleUseUp(row: StockView) {
    setEditingId(null);
    run(
      withRestockCheck(db, ctx, [row.itemId], () => markUsedUp(db, row.id)).then(({ added }) => {
        showUsedUp(row, row.name);
        showAdded(added);
      }),
      'Vorrat aufbrauchen',
    );
  }

  function handleThrowAway(row: StockView) {
    setEditingId(null);
    run(
      withRestockCheck(db, ctx, [row.itemId], () => markThrownAway(db, row.id)).then(({ added }) => {
        showUsedUp(row, row.name, true);
        showAdded(added);
      }),
      'Vorrat wegwerfen',
    );
  }

  async function handleSave(row: StockView, patch: StockPatch, changes: ItemChanges) {
    try {
      // 1. Umbenennen = Umzug wie im Einkauf: Einkaufseinträge ziehen gleich mit, Posten und Mindestbestände hier.
      //    Zuerst, damit alles Weitere am gültigen Artikel landet (gibt es den Namen schon, ist das der vorhandene).
      let itemId = row.itemId;
      let name = row.name;
      if (changes.name) {
        const renamed = await renameCatalogItem(db, ctx, row.itemId, changes.name);
        itemId = renamed.item.id;
        name = renamed.item.name;
        if (renamed.status === 'moved') {
          await repairMergedStock(db, householdId);
          await repairMergedMinimums(db, ctx);
        }
      }
      // 2. Posten und Artikel; eine ausdrücklich gewählte Kategorie / ein Mindestbestand gilt auch nach dem Umzug
      const { added } = await withRestockCheck(db, ctx, [itemId], async () => {
        if (changes.usedUp) await markUsedUp(db, row.id);
        else await updateStock(db, row.id, patch);
        if (changes.categoryId !== undefined) await setItemCategory(db, itemId, changes.categoryId);
        if (changes.shelfLifeDays !== undefined) await setItemShelfLife(db, itemId, changes.shelfLifeDays);
        if (changes.minimum?.kind === 'set') await setMinimum(db, ctx, itemId, changes.minimum.input);
        if (changes.minimum?.kind === 'remove') await removeMinimum(db, householdId, itemId);
      });
      // 3. Foto gehört zum Artikel (gilt auch im Einkauf)
      const imageChange = changes.image
        ? await applyImageDraft(db, { table: 'items', id: itemId, householdId, folder: 'einkauf' }, changes.image)
        : null;
      setEditingId(null);
      if (changes.usedUp) showUsedUp(row, name);
      else if (changes.taken) {
        const { amount, rest } = changes.taken;
        toast(amount ? t('pantry.stock.takenToast', { name, amount, rest }) : t('pantry.stock.leftToast', { name, rest }), {
          duration: UNDO_MS,
          action: { label: t('common.undo'), onClick: () => run(restoreStock(db, row), 'Rückgängig') },
        });
      }
      showAdded(added);
      showImageToast(db, imageChange, name, UNDO_MS);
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

  // ---- Nachkaufen ----

  /**
   * Liste vorbelegen: Ziel-Liste des Mindestbestands (bei einem Artikel), sonst die zuletzt benutzte.
   * Menge: die fehlende Menge zum Mindestbestand (Wunsch 2026-12-19), sonst leer in der Einheit der Posten.
   */
  function openBuyAgain(targets: { itemId: string; name: string }[], unit: string | null = null) {
    const unique = [...new Map(targets.map((x) => [x.itemId, x])).values()];
    if (!unique.length) return;
    run(
      (async () => {
        const single = unique.length === 1 ? unique[0]! : null;
        const minimum = single ? await minimumFor(db, householdId, single.itemId) : null;
        const wantedList = minimum ? effectiveList(lists ?? [], minimum.target_list_id)?.id : null;
        const listId = wantedList ?? (await lastUsedListId(db, householdId)) ?? '';
        const amount = single ? await suggestedRestockAmount(db, householdId, single.itemId) : null;
        setBuyAgain({ items: unique, listId, amount, unit: amount?.unit ?? minimum?.unit ?? unit });
      })(),
      'Nachkaufen vorbereiten',
    );
  }

  async function confirmBuyAgain(listId: string, amount: ListAmount | null) {
    if (!buyAgain) return;
    try {
      const { changed, unchanged } = await buyAgainItems(db, ctx, buyAgain.items, listId || null, amount);
      setBuyAgain(null);
      stopSelecting();
      if (!changed.length) {
        const same = unchanged[0];
        if (same) {
          toast(
            unchanged.length > 1
              ? t('pantry.buyAgain.existsMany', { count: unchanged.length, list: same.listName })
              : t('pantry.buyAgain.exists', { name: withAmount(same), list: same.listName }),
          );
        }
        return;
      }
      toast(changed.length > 1 ? t('pantry.buyAgain.many', { count: changed.length, list: changed[0]!.listName }) : additionText(changed), {
        duration: UNDO_MS,
        action: { label: t('common.undo'), onClick: () => run(undoRestockAdditions(db, changed), 'Rückgängig') },
      });
    } catch (error) {
      showError(error, 'Nachkaufen');
    }
  }

  // ---- Auswahl: Aktionen ----

  function selectionUseUp(thrown = false) {
    const rows = selectedViews;
    if (!rows.length) return;
    stopSelecting();
    run(
      withRestockCheck(
        db,
        ctx,
        rows.map((r) => r.itemId),
        () => markUsedUpMany(db, rows.map((r) => r.id), new Date(), thrown ? 'weggeworfen' : 'aufgebraucht'),
      ).then(({ result: previous, added }) => {
        toast(t(thrown ? 'pantry.select.thrownAway' : 'pantry.select.usedUp', { count: previous.length }), {
          duration: UNDO_MS,
          action: { label: t('common.undo'), onClick: () => run(restoreStocks(db, previous), 'Rückgängig') },
        });
        showAdded(added);
      }),
      'Auswahl aufbrauchen',
    );
  }

  function selectionMove(locationId: string | null) {
    const rows = selectedViews;
    setMoveOpen(false);
    stopSelecting();
    run(
      moveStocks(db, rows.map((r) => r.id), locationId).then((previous) => {
        if (!previous.length) return;
        const place = locations?.find((l) => l.id === locationId)?.name ?? t('pantry.location.none');
        toast(t('pantry.select.moved', { count: previous.length, location: place }), {
          duration: UNDO_MS,
          action: { label: t('common.undo'), onClick: () => run(restoreStockLocations(db, previous), 'Rückgängig') },
        });
      }),
      'Lagerort ändern',
    );
  }

  // Im einzelnen Lagerort nicht genau diesen vorbelegen (sonst würde „Verschieben“ nichts tun)
  const moveInitial =
    view.kind === 'location' ? (locations.find((l) => l.id !== view.location.id)?.id ?? '') : (locations[0]?.id ?? '');
  const sheetData: SheetData = { locations, categories, lists, minimums, stock: resolvedStock };
  const empty = views.length === 0;
  const isAll = view.kind === 'all';
  const title = isAll ? t('module.pantry') : viewName(view);
  const choices = allViews(locations, hasLoose);
  const hasRows = groups.length > 0;
  const searching = Boolean(query.trim());
  const freezerIds = new Set(locations.filter((l) => isFreezer(l)).map((l) => l.id));
  const shownLocation = view.kind === 'location' ? view.location : null;

  return (
    <div className="lg:grid lg:grid-cols-[15rem_minmax(0,1fr)] lg:gap-8">
      <aside className="pb-3 lg:sticky lg:top-6 lg:self-start lg:pt-2 lg:pb-0">
        <LocationPickerButton view={view} onOpen={() => setOverviewOpen(true)} />
        <LocationSwitcher views={choices} active={view} summaries={summaries} onSelect={selectView} onManage={readOnly ? undefined : openManage} />
      </aside>

      <div className="flex min-w-0 max-w-2xl flex-col gap-4">
        <PageHeader
          title={title}
          actions={
            selecting ? null : (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" size="icon" aria-label={t('pantry.menu')}>
                    <Ellipsis />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  {readOnly ? null : (
                    <DropdownMenuItem disabled={!hasRows || restockFilter} onSelect={startSelecting}>
                      <ListChecks />
                      {t('pantry.select.start')}
                    </DropdownMenuItem>
                  )}
                  {shownLocation && !readOnly ? (
                    <DropdownMenuItem onSelect={() => setLocationDialog({ open: true, location: shownLocation })}>
                      <Pencil />
                      {t('pantry.locations.editCurrent')}
                    </DropdownMenuItem>
                  ) : null}
                  {readOnly ? null : (
                    <DropdownMenuItem onSelect={openManage}>
                      <Warehouse />
                      {t('pantry.locations.manage')}
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuItem onSelect={openWaste}>
                    <Trash2 />
                    {t('pantry.waste.open')}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )
          }
        />

        {selecting ? (
          <div className="sticky top-0 z-10 -mx-4 flex flex-col gap-2 border-b border-border bg-background px-4 pt-2 pb-3 md:mx-0 md:rounded-2xl md:border md:px-3">
            <div className="flex flex-wrap items-center gap-2">
              <p className="min-w-0 flex-1 basis-40 font-semibold" aria-live="polite">
                {selectedViews.length ? t('pantry.select.count', { count: selectedViews.length }) : t('pantry.select.hint')}
              </p>
              <div className="ml-auto flex flex-wrap justify-end gap-2">
                <Button variant="ghost" onClick={() => setSelected(new Set(shownIds))}>
                  {t('pantry.select.all')}
                </Button>
                <Button variant="outline" onClick={stopSelecting}>
                  {t('pantry.select.done')}
                </Button>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" disabled={!selectedViews.length} onClick={() => selectionUseUp()}>
                <PackageCheck />
                {t('pantry.select.useUp')}
              </Button>
              <Button variant="outline" disabled={!selectedViews.length} onClick={() => selectionUseUp(true)}>
                <Trash2 />
                {t('pantry.select.throwAway')}
              </Button>
              <Button variant="outline" disabled={!selectedViews.length} onClick={() => setMoveOpen(true)}>
                <Warehouse />
                {t('pantry.select.move')}
              </Button>
              <Button
                variant="outline"
                disabled={!selectedViews.length}
                onClick={() => openBuyAgain(selectedViews.map((r) => ({ itemId: r.itemId, name: r.name })))}
              >
                <ShoppingCart />
                {t('pantry.select.buyAgain')}
              </Button>
            </div>
          </div>
        ) : readOnly ? (
          <ReadOnlyNotice householdName={householdName} />
        ) : (
          <div className="flex flex-col gap-2">
            <AddItemBar items={items} openItemIds={NO_OPEN_ITEMS} texts={ADD_TEXTS} accent={ADD_ACCENT} onAdd={handleAdd} />
            <p className="px-1 text-sm text-muted-foreground">
              {isAll ? t('pantry.add.auto') : t('pantry.add.into', { location: viewName(view) })}
            </p>
          </div>
        )}

        {shownLocation?.image_path ? (
          <div className="flex items-center gap-2 rounded-xl bg-muted/60 py-1 pr-3 pl-1">
            <ImageZoomButton path={shownLocation.image_path} name={shownLocation.name} />
            <p className="min-w-0 flex-1 text-sm text-muted-foreground">
              {shownLocation.image_taken_at
                ? t('pantry.locations.photoTaken', { date: formatDateTime(new Date(shownLocation.image_taken_at)) })
                : t('pantry.locations.photo')}
            </p>
          </div>
        ) : null}

        {!empty || below.length ? (
          <div className="flex flex-col gap-2">
            {!empty && !restockFilter ? (
              <div className="flex flex-wrap gap-2">
                <div className="relative min-w-0 flex-1 basis-48">
                  <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
                  <input
                    type="search"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    aria-label={t('pantry.search.label')}
                    placeholder={t('pantry.search.placeholder')}
                    enterKeyHint="search"
                    className={cn(selectClass, 'pr-11 pl-9 [&::-webkit-search-cancel-button]:hidden')}
                  />
                  {query ? (
                    <button
                      type="button"
                      onClick={() => setQuery('')}
                      aria-label={t('pantry.search.clear')}
                      className="absolute top-0 right-0 flex size-11 items-center justify-center rounded-lg text-muted-foreground hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
                    >
                      <X aria-hidden className="size-4" />
                    </button>
                  ) : null}
                </div>
                <select
                  value={sort}
                  onChange={(e) => setPrefs({ sort: e.target.value as StockSort })}
                  aria-label={t('pantry.sort.label')}
                  className={cn(selectClass, 'w-auto shrink-0')}
                >
                  {STOCK_SORTS.map((s) => (
                    <option key={s} value={s}>
                      {t(SORT_LABEL[s])}
                    </option>
                  ))}
                </select>
              </div>
            ) : null}
            <div
              role="group"
              aria-label={t('pantry.filter.label')}
              className="-mx-4 scrollbar-none flex gap-2 overflow-x-auto px-4 pb-1 md:mx-0 md:flex-wrap md:px-0"
            >
              {!empty ? (
                <Chip active={expiring} onClick={() => updateParams({ filter: expiring ? null : 'bald' })}>
                  {expiring ? null : <AlarmClock aria-hidden className="size-4 text-prio-orange" />}
                  {t('pantry.filter.expiring')}
                </Chip>
              ) : null}
              {isAll ? (
                <Chip
                  active={restockFilter}
                  onClick={() => {
                    stopSelecting();
                    updateParams({ filter: restockFilter ? null : 'nachkaufen' });
                  }}
                >
                  {restockFilter ? null : <ShoppingCart aria-hidden className="size-4 text-mod-pantry" />}
                  {t('pantry.filter.restock')}
                </Chip>
              ) : null}
            </div>
          </div>
        ) : null}

        {restockFilter ? (
          <BelowSection
            rows={below}
            onEdit={readOnly ? blocked : (row) => setMinimumTarget({ itemId: row.itemId, name: row.name, minimum: row.minimum })}
            onBuyAgain={readOnly ? blocked : (row) => openBuyAgain([{ itemId: row.itemId, name: row.name }], row.minimum.unit)}
          />
        ) : empty ? (
          <EmptyState
            icon={Refrigerator}
            accent="pantry"
            title={t('pantry.empty.title')}
            text={readOnly ? t('guest.emptyText') : t('pantry.empty.text')}
          />
        ) : !hasRows ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl bg-muted px-4 py-3" role="status">
            <p className="flex-1 basis-48 text-muted-foreground">
              {searching
                ? t('pantry.search.nothing', { query: query.trim() })
                : expiring
                  ? t('pantry.filter.nothingExpiring')
                  : t('pantry.view.empty', { location: title })}
            </p>
            {searching || expiring ? (
              <Button
                variant="ghost"
                className="-mr-2"
                onClick={() => {
                  setQuery('');
                  updateParams({ filter: null });
                }}
              >
                {t('pantry.filter.reset')}
              </Button>
            ) : null}
          </div>
        ) : (
          groups.map((group) => (
            <StockGroupSection
              key={group.key}
              group={group}
              // Ein einzelner Lagerort steht schon oben als Titel; Überschriften nur bei „Alle“ oder nach Kategorie
              hideHeading={!isAll && group.kind === 'location'}
              locations={isAll && group.kind === 'category' ? locations : undefined}
              freezerIds={freezerIds}
              today={today}
              onEdit={readOnly ? blocked : (v) => setEditingId(v.id)}
              onTakeOne={readOnly ? blocked : handleTakeOne}
              onBuyAgain={readOnly ? blocked : (v) => openBuyAgain([{ itemId: v.itemId, name: v.name }], v.unit)}
              selection={selecting ? { selected, onSelect: toggleSelected } : undefined}
            />
          ))
        )}
      </div>

      <LocationOverviewSheet
        open={overviewOpen}
        views={choices}
        active={view}
        summaries={summaries}
        onOpenChange={setOverviewOpen}
        onSelect={selectView}
        onNew={
          readOnly
            ? undefined
            : () => {
                setOverviewOpen(false);
                setLocationDialog({ open: true, location: null });
              }
        }
        onManage={readOnly ? undefined : openManage}
      />
      <LocationDialog
        open={locationDialog.open}
        location={locationDialog.location}
        isDuplicate={(name) => Boolean(findDuplicateName(locations, name, locationDialog.location?.id))}
        onOpenChange={(open) => !open && setLocationDialog({ open: false, location: null })}
        onSubmit={handleLocationSubmit}
        onDelete={handleLocationDelete}
      />
      <StockEditSheet
        view={editing}
        data={sheetData}
        onClose={() => setEditingId(null)}
        onSave={handleSave}
        onUseUp={handleUseUp}
        onThrowAway={handleThrowAway}
      />
      <MinimumSheet
        target={minimumTarget}
        lists={lists}
        stock={resolvedStock}
        onClose={() => setMinimumTarget(null)}
        onSave={handleMinimumSave}
      />
      <BuyAgainDialog request={buyAgain} lists={lists} onClose={() => setBuyAgain(null)} onConfirm={confirmBuyAgain} />
      <MoveDialog
        open={moveOpen}
        count={selectedViews.length}
        locations={locations}
        initial={moveInitial}
        onClose={() => setMoveOpen(false)}
        onConfirm={selectionMove}
      />
    </div>
  );
}
