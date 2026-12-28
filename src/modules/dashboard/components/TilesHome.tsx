import { Suspense, useMemo, useRef, useState, type PointerEvent, type RefObject } from 'react';
import { EyeOff, Pencil, Plus, RotateCcw, Search, Sprout, Sun } from 'lucide-react';
import { HouseholdSwitcher } from '@/shared/household/HouseholdSwitcher';
import { t } from '@/shared/i18n';
import { formatLongDate } from '@/shared/i18n/format';
import { useHistoryOverlay } from '@/shared/lib/useHistoryOverlay';
import { cn } from '@/shared/lib/utils';
import { useHiddenModules } from '@/shared/modules/hiddenModules';
import { homeOrder, mergeOrder, SEARCH_TILE, sortBySaved, tileSizeOf, TILES_START, TODAY_TILE, toggleId } from '@/shared/modules/layout';
import { useLayout } from '@/shared/modules/LayoutProvider';
import { useModules } from '@/shared/modules/ModulesContext';
import type { ModuleManifest, TileSize } from '@/shared/modules/types';
import { useData } from '@/shared/sync/DataProvider';
import { AddList, ArrangeSheet, DragChip, RemoveButton, StepButtons, StepChoice } from '@/shared/ui/arranging';
import { Button } from '@/shared/ui/button';
import { ConfirmDialog } from '@/shared/ui/confirm-dialog';
import { EmptyState } from '@/shared/ui/empty-state';
import { HomeTileSkeleton } from '@/shared/ui/home-tile';
import { PageHeader } from '@/shared/ui/page-header';
import { useArrange, useEditFocus, useGlide, useLeave, type Arrange } from '@/shared/ui/useArrange';
import { pulledSize, type Grip } from '../data/resize';
import { ExportReminder } from './ExportReminder';
import { SearchRow } from './SearchRow';
import { TodayTile } from './Today';

/** Element der Startseite: Kachel eines Bereichs, „Heute“ oder die Zeile mit der Suche */
type HomeItem = Pick<ModuleManifest, 'id' | 'title' | 'icon' | 'accent' | 'dashboardTile' | 'tileSizes' | 'tileStart'>;

const SEARCH_ITEM: HomeItem = { id: SEARCH_TILE, title: 'quickAdd.tile', icon: Search, accent: 'default' };
/** Gäste haben kein Plus */
const SEARCH_ITEM_GUEST: HomeItem = { ...SEARCH_ITEM, title: 'search.title' };
const TODAY_ITEM: HomeItem = { id: TODAY_TILE, title: 'today.title', icon: Sun, accent: 'default', tileSizes: ['small', 'wide'] };

/**
 * So viele Spalten, wie nebeneinander passen, alle gleich breit: mit Seitenleiste immer zwei, ab rund 1176 px Fensterbreite drei. Kleine Kacheln
 * rücken in Lücken nach.
 */
const TILE_GRID = 'grid grid-flow-row-dense gap-4 grid-cols-[repeat(auto-fill,minmax(min(16.5rem,100%),1fr))]';
const GAP = 16;
const SPAN: Record<TileSize, string> = { small: '', wide: 'col-span-2', large: 'col-span-2 row-span-2' };

/**
 * Startseite am PC: Datum und die Kacheln der Bereiche (Manifest `dashboardTile`) in eigener Reihenfolge und Größe
 * (docs/VISION.md 6.6c). Langes Drücken oder „Startseite bearbeiten“ öffnet den Bearbeiten-Modus auf der Seite selbst.
 */
export function TilesHome({ now }: { now: Date }) {
  const { canWrite } = useData();
  const modules = useModules();
  const { hidden: off } = useHiddenModules();
  const { layout, change } = useLayout();
  const edit = useHistoryOverlay('home-edit');
  const add = useHistoryOverlay('home-add');
  const editing = edit.open || add.open;

  // Die Suche und alle Kacheln der Bereiche, die auf diesem Gerät nicht ganz ausgeblendet sind
  const tiles = useMemo(() => {
    const areas = modules.filter((m) => m.dashboardTile && !off.has(m.id)).sort((a, b) => a.order - b.order);
    return areas.length ? sortBySaved<HomeItem>([canWrite ? SEARCH_ITEM : SEARCH_ITEM_GUEST, TODAY_ITEM, ...areas], layout.tileOrder) : [];
  }, [modules, off, layout.tileOrder, canWrite]);
  const isShown = (m: HomeItem) => (m.id === TODAY_TILE ? layout.tilesToday : !layout.hiddenTiles.includes(m.id));
  const shown = tiles.filter(isShown);
  const hidden = tiles.filter((m) => !isShown(m));
  const switchedOff = modules.filter((m) => m.dashboardTile && m.hideable && off.has(m.id));
  const itemOf = (id: string) => tiles.find((m) => m.id === id)!;
  const setShown = (id: string, on: boolean) => change((l) => (id === TODAY_TILE ? { tilesToday: on } : { hiddenTiles: toggleId(l.hiddenTiles, id, !on) }));

  const arrange = useArrange({
    saved: shown.map((m) => m.id),
    editing,
    onEdit: edit.show,
    onSave: (ids) => change((l) => ({ tileOrder: mergeOrder(homeOrder(l.tileOrder, tiles.map((m) => m.id)), ids) })),
    nameOf: (id) => t(itemOf(id).title),
  });
  const { grid, ids, dom, dragged, held, ghost } = arrange;
  useGlide(grid, `${ids.join()} ${shown.map((m) => tileSizeOf(m, layout.tileSizes)).join()}`);
  useLeave(edit.open, edit.hide, () => document.getElementById('main'));

  const doneRef = useRef<HTMLButtonElement>(null);
  const addRef = useRef<HTMLButtonElement>(null);
  const footRef = useRef<HTMLButtonElement>(null);
  const [resetting, setResetting] = useState(false);
  useEditFocus(editing, held, doneRef, () => footRef.current);

  const dim = cn('transition-opacity duration-150', editing && 'opacity-35');
  const canAdd = hidden.length > 0 || switchedOff.length > 0;

  return (
    <div className="max-w-4xl">
      {/* Beide Köpfe liegen im selben Feld: Beim Wechsel ändert sich die Höhe nicht. „Fertig“ bleibt beim Scrollen oben stehen. */}
      {/* Etwas breiter als die Kacheln, damit „–“ und Griffe beim Scrollen ganz darunter verschwinden */}
      <div className={cn('grid *:[grid-area:1/1]', editing && 'sticky top-0 z-10 -mx-4 bg-background px-4')}>
        <div className={cn('min-w-0', editing && 'invisible')}>
          <PageHeader title={formatLongDate(now)} />
        </div>
        {editing ? (
          <div className="flex items-center justify-between gap-4 self-center">
            <div className="min-w-0">
              <h1 className="text-[22px] leading-tight font-bold tracking-[-0.015em]">{t('home.edit')}</h1>
              <p className="text-sm text-muted-foreground max-lg:sr-only">{t('home.edit.hint')}</p>
            </div>
            <Button ref={doneRef} className="shrink-0" onClick={edit.hide}>
              {t('common.done')}
            </Button>
          </div>
        ) : null}
      </div>
      <div inert={editing} className={dim}>
        {/* Schmales Fenster: Wechsler hier, sonst steht er in der Seitenleiste */}
        <HouseholdSwitcher className="mb-5 pc-wide:hidden" />
        <ExportReminder />
      </div>
      <p aria-live="polite" className="sr-only">
        {arrange.said}
      </p>

      {tiles.length ? null : <EmptyState icon={Sprout} title={t('dashboard.empty.title')} text={t('dashboard.empty.text')} />}
      {tiles.length && !shown.length && !editing ? <EmptyState icon={EyeOff} title={t('dashboard.allHidden.title')} text={t('dashboard.allHidden.text')} /> : null}
      <ul
        ref={grid}
        aria-label={t('dashboard.tiles')}
        onDragStart={(event) => event.preventDefault()}
        className={cn('relative select-none [-webkit-touch-callout:none]', TILE_GRID)}
      >
        {dom.map((id) => {
          const item = itemOf(id);
          const size = tileSizeOf(item, layout.tileSizes);
          return (
            <TileCell
              key={id}
              item={item}
              size={size}
              order={ids.indexOf(id)}
              arrange={arrange}
              editing={editing}
              // Solange der Finger noch auf der Kachel liegt, bleibt sie erreichbar, sonst bräche das Ziehen ab
              still={editing && !held}
              grid={grid}
              onHide={() => {
                arrange.deselect();
                setShown(id, false);
                doneRef.current?.focus({ preventScroll: true });
              }}
              onSize={(next) => {
                change((l) => ({ tileSizes: { ...l.tileSizes, [id]: next } }));
                arrange.say(t('home.size.changed', { name: t(item.title), size: t(`home.size.${next}`) }));
              }}
              now={now}
            />
          );
        })}
        {editing && canAdd ? (
          <li style={{ order: ids.length }} className="min-w-0">
            <button
              ref={addRef}
              type="button"
              aria-haspopup="dialog"
              onClick={add.show}
              className="flex h-full min-h-32 w-full flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-input font-semibold text-muted-foreground outline-none hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              <Plus aria-hidden className="size-7" strokeWidth={1.9} />
              {t('home.icons.add')}
            </button>
          </li>
        ) : null}
      </ul>

      {tiles.length && !editing ? (
        <Button
          ref={footRef}
          variant="ghost"
          className="mx-auto mt-6 flex text-muted-foreground"
          onClick={edit.show}
        >
          <Pencil aria-hidden />
          {t('home.edit')}
        </Button>
      ) : editing ? (
        <Button variant="ghost" className="mx-auto mt-6 flex text-muted-foreground" onClick={() => setResetting(true)}>
          <RotateCcw aria-hidden />
          {t('home.reset.tiles')}
        </Button>
      ) : null}

      {dragged ? <DragChip item={itemOf(dragged)} ghost={ghost} /> : null}
      <ArrangeSheet open={add.open} onClose={add.hide} title={t('home.addTitle')} hint={t('home.icons.addHint')} opener={addRef} fallback={doneRef}>
        <AddList
          items={hidden}
          switchedOff={switchedOff}
          labelOf={(name) => t('home.edit.show', { name })}
          onAdd={(id) => {
            // Ans Ende, dort sucht man das Neue zuerst
            change((l) => ({
              tileOrder: [...homeOrder(l.tileOrder, tiles.map((m) => m.id)).filter((x) => x !== id), id],
              ...(id === TODAY_TILE ? { tilesToday: true } : { hiddenTiles: toggleId(l.hiddenTiles, id, false) }),
            }));
            if (hidden.length === 1) add.hide();
          }}
        />
      </ArrangeSheet>
      <ConfirmDialog
        open={resetting}
        onOpenChange={setResetting}
        title={t('home.reset.title')}
        description={t('home.reset.wide')}
        confirmLabel={t('home.reset')}
        onConfirm={() => {
          arrange.deselect();
          change(() => TILES_START);
        }}
      />
    </div>
  );
}

function TileCell({
  item,
  size,
  order,
  arrange,
  editing,
  still,
  grid,
  onHide,
  onSize,
  now,
}: {
  item: HomeItem;
  size: TileSize;
  order: number;
  arrange: Arrange;
  editing: boolean;
  still: boolean;
  grid: RefObject<HTMLUListElement | null>;
  onHide: () => void;
  onSize: (size: TileSize) => void;
  now: Date;
}) {
  const name = t(item.title);
  const isSearch = item.id === SEARCH_TILE;
  const selected = arrange.selected === item.id;
  const dragged = arrange.dragged === item.id;
  const sizes = item.tileSizes ?? [];
  const Tile = item.dashboardTile;
  return (
    <li data-area={item.id} style={{ order }} className={cn('relative min-w-0', isSearch ? 'col-span-full' : SPAN[size])}>
      <div className={cn('h-full', dragged && 'opacity-30')}>
        <div inert={still} className={cn('h-full', editing && '[&>div]:opacity-60 [&>section>*]:opacity-60')}>
          {isSearch ? (
            <SearchRow />
          ) : Tile ? (
            <Suspense fallback={<HomeTileSkeleton size={size} />}>
              <Tile size={size} />
            </Suspense>
          ) : (
            <TodayTile now={now} size={size} />
          )}
        </div>
        {still ? (
          <>
            <button
              type="button"
              aria-pressed={selected}
              aria-label={t('home.tile.choose', { name })}
              onClick={() => arrange.toggle(item.id)}
              className={cn(
                'absolute inset-0 rounded-2xl outline-none focus-visible:ring-3 focus-visible:ring-ring/50',
                isSearch && 'pc:max-w-xl',
                selected && 'inset-ring-2 inset-ring-primary',
              )}
            />
            {arrange.dragged ? null : (
              <>
                {selected ? (
                  <div data-no-drag className={cn('absolute inset-x-12 z-1 mx-auto max-w-sm', isSearch ? 'top-0.5 pc:max-w-md' : 'top-24')}>
                    <StepButtons arrange={arrange} />
                  </div>
                ) : null}
                {sizes.length > 1 ? (
                  <>
                    {/* deckt die Knöpfe im Fuß der Kachel zu */}
                    <div className="absolute inset-x-2 bottom-2 z-1 bg-card">
                      <StepChoice
                        label={t('home.size', { name })}
                        className="mx-auto max-w-sm"
                        options={sizes.map((value) => ({ value, text: t(`home.size.${value}`) }))}
                        value={size}
                        onChange={onSize}
                      />
                    </div>
                    <ResizeGrips size={size} sizes={sizes} grid={grid} onSize={onSize} />
                  </>
                ) : null}
                <RemoveButton label={t('home.edit.hide', { name })} onClick={onHide} className="-top-3.5 -left-3.5" />
              </>
            )}
          </>
        ) : null}
      </div>
    </li>
  );
}

type Frame = { size: TileSize; left: number; width: number; height: number };

/** Rechte Kante und Ecke zum Ziehen; ein Rahmen zeigt vorher, auf welche Stufe die Kachel einrastet. Ohne Ziehen geht es über die Auswahl. */
function ResizeGrips({ size, sizes, grid, onSize }: { size: TileSize; sizes: readonly TileSize[]; grid: RefObject<HTMLUListElement | null>; onSize: (size: TileSize) => void }) {
  const [frame, setFrame] = useState<Frame | null>(null);
  const start = useRef<{ x: number; y: number; grip: Grip; column: number; row: number; cell: DOMRect; area: DOMRect } | null>(null);

  const down = (grip: Grip) => (event: PointerEvent<HTMLSpanElement>) => {
    const cell = event.currentTarget.closest('[data-area]')?.getBoundingClientRect();
    const area = grid.current?.getBoundingClientRect();
    if (!cell || !area || event.button || !event.isPrimary) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    const column = size === 'small' ? cell.width : (cell.width - GAP) / 2;
    const row = size === 'large' ? (cell.height - GAP) / 2 : cell.height;
    start.current = { x: event.clientX, y: event.clientY, grip, column, row, cell, area };
    show(size);
  };
  const show = (next: TileSize) => {
    const s = start.current!;
    const width = next === 'small' ? s.column : s.column * 2 + GAP;
    // In der letzten Spalte wächst sie nach links, der Rahmen bleibt auf der Seite
    const left = Math.min(0, s.area.right - s.cell.left - width);
    setFrame((f) => (f?.size === next ? f : { size: next, left, width, height: next === 'large' ? s.row * 2 + GAP : s.row }));
  };
  const at = (event: PointerEvent) => {
    const s = start.current!;
    return pulledSize(
      { from: size, grip: s.grip, dx: event.clientX - s.x, dy: event.clientY - s.y, column: s.column, row: s.row, right: window.innerWidth - s.x, below: window.innerHeight - s.y },
      sizes,
    );
  };
  const end = (save: boolean) => (event: PointerEvent) => {
    if (!start.current) return;
    const next = at(event);
    start.current = null;
    setFrame(null);
    if (save && next !== size) onSize(next);
  };
  const grip = (which: Grip, className: string, mark: string) => (
    <span
      aria-hidden
      data-no-drag
      onPointerDown={down(which)}
      onPointerMove={(event) => start.current && show(at(event))}
      onPointerUp={end(true)}
      onPointerCancel={end(false)}
      className={cn('absolute z-2 grid touch-none place-items-center', className)}
    >
      <span className={cn('bg-primary ring-[2.5px] ring-background', mark)} />
    </span>
  );
  return (
    <>
      {frame ? (
        <span
          aria-hidden
          style={{ left: frame.left, width: frame.width, height: frame.height }}
          className="pointer-events-none absolute top-0 z-3 grid place-items-center rounded-2xl border-3 border-dashed border-primary bg-primary/10"
        >
          <span className="rounded-full bg-primary px-4 py-1.5 font-semibold text-primary-foreground">{t(`home.size.${frame.size}`)}</span>
        </span>
      ) : null}
      {grip('edge', 'top-1/2 -right-5.5 h-20 w-11 -translate-y-1/2 cursor-ew-resize', 'h-12 w-1.5 rounded-full')}
      {grip('corner', '-right-5.5 -bottom-5.5 size-11 cursor-nwse-resize', 'size-4 rounded-full')}
    </>
  );
}
