import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router';
import { toast } from 'sonner';
import { AlarmClock, Check, MapPinOff, Refrigerator, Warehouse } from 'lucide-react';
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
import { StockEditSheet } from '../components/StockEditSheet';
import { StockItem } from '../components/StockItem';
import { useCatalogItems, useLocations, usePantrySetup, useStock, useStockRepair, useToday } from '../data/hooks';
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
import { groupStock, toStockViews, type StockView } from '../data/views';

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
 * - `ansicht=lagerorte`: Lagerorte verwalten (eigener Schritt im Verlauf)
 * - `posten=<id>` (von der Startseiten-Kachel): öffnet einmalig diesen Posten und verschwindet dann aus der Adresse
 */
export default function PantryPage() {
  const ready = usePantrySetup();
  const { db, userId, householdId } = useData();
  const locations = useLocations();
  const stock = useStock();
  const items = useCatalogItems();
  const today = useToday();
  useStockRepair(stock, items);
  const [params, setParams] = useSearchParams();
  const [editingId, setEditingId] = useState<string | null>(null);

  const views = useMemo(() => toStockViews(stock ?? [], items ?? [], today), [stock, items, today]);
  const locationParam = params.get('ort');
  const filterLocation =
    locationParam === 'ohne' ? 'none' : locations?.some((l) => l.id === locationParam) ? locationParam : null;
  const expiring = params.get('filter') === 'bald';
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

  if (!ready || !locations || !stock || !items) return <LoadingScreen label={t('pantry.preparing')} />;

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

  function showUsedUp(previous: Pick<StockRow, 'id' | 'quantity'>, name: string) {
    toast(t('pantry.usedUp', { name }), {
      duration: UNDO_MS,
      action: { label: t('common.undo'), onClick: () => run(restoreStock(db, previous), 'Rückgängig') },
    });
  }

  function handleTakeOne(view: StockView) {
    run(
      takeOne(db, view.id).then((result) => {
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
      markUsedUp(db, view.id).then(() => showUsedUp(view, view.name)),
      'Vorrat aufbrauchen',
    );
  }

  async function handleSave(view: StockView, patch: StockPatch) {
    try {
      await updateStock(db, view.id, patch);
      setEditingId(null);
    } catch (error) {
      showError(error, 'Vorrat speichern');
    }
  }

  const empty = views.length === 0;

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

      {!empty ? (
        <div className="flex flex-col gap-2">
          <div role="group" aria-label={t('pantry.filter.label')} className="-mx-4 scrollbar-none flex gap-2 overflow-x-auto px-4 pb-1 md:mx-0 md:flex-wrap md:px-0">
            <Chip active={expiring} onClick={() => updateParams({ filter: expiring ? null : 'bald' })}>
              {expiring ? null : <AlarmClock aria-hidden className="size-4 text-prio-orange" />}
              {t('pantry.filter.expiring')}
            </Chip>
          </div>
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
        </div>
      ) : null}

      {empty ? (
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
        groups.map((group) => <StockGroupSection key={group.location?.id ?? 'ohne'} location={group.location} rows={group.rows} today={today} onEdit={(v) => setEditingId(v.id)} onTakeOne={handleTakeOne} />)
      )}

      <StockEditSheet
        view={editing}
        locations={locations}
        onClose={() => setEditingId(null)}
        onSave={handleSave}
        onUseUp={handleUseUp}
      />
    </div>
  );
}

function StockGroupSection({
  location,
  rows,
  today,
  onEdit,
  onTakeOne,
}: {
  location: LocationRow | null;
  rows: StockView[];
  today: string;
  onEdit: (view: StockView) => void;
  onTakeOne: (view: StockView) => void;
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
          <StockItem key={view.id} view={view} today={today} onEdit={onEdit} onTakeOne={onTakeOne} />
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
