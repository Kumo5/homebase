import { Suspense, useLayoutEffect, useMemo, useRef, useState } from 'react';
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
import { AddList, ArrangeSheet, RemoveButton, StepChoice } from '@/shared/ui/arranging';
import { Button } from '@/shared/ui/button';
import { ConfirmDialog } from '@/shared/ui/confirm-dialog';
import { EmptyState } from '@/shared/ui/empty-state';
import { HomeTileSkeleton } from '@/shared/ui/home-tile';
import { PageHeader } from '@/shared/ui/page-header';
import { useEditFocus, useLeave } from '@/shared/ui/useArrange';
import { NewsCard } from '@/shared/welcome/NewsCard';
import { placed, reading, rowsOf, spotsOf, withSpots, type Box, type Boxes } from '../data/places';
import { tileSpan } from '../data/resize';
import { ExportReminder } from './ExportReminder';
import { Grips, SizeTag, Slot, SpotButtons } from './Handles';
import { SearchRow } from './SearchRow';
import { TodayTile } from './Today';
import { usePlaces, type Places } from './usePlaces';

/** Element der Startseite: Kachel eines Bereichs, „Heute“ oder die Zeile mit der Suche */
type HomeItem = Pick<ModuleManifest, 'id' | 'title' | 'icon' | 'accent' | 'dashboardTile' | 'tileSizes' | 'tileStart'>;

const SEARCH_ITEM: HomeItem = { id: SEARCH_TILE, title: 'quickAdd.tile', icon: Search, accent: 'default' };
/** Gäste haben kein Plus */
const SEARCH_ITEM_GUEST: HomeItem = { ...SEARCH_ITEM, title: 'search.title' };
const TODAY_ITEM: HomeItem = { id: TODAY_TILE, title: 'today.title', icon: Sun, accent: 'default', tileSizes: ['small', 'wide'] };

/** So breit ist eine Kachel mindestens: mit Seitenleiste stehen immer zwei nebeneinander, ab rund 1176 px Fensterbreite drei */
const TILE_REM = 16.5;
const GAP = 16;
/** Höhe einer kleinen Kachel samt Abstand */
const ROW_REM = 21.75;
const rem = (value: number) => value * parseFloat(getComputedStyle(document.documentElement).fontSize);

/**
 * Startseite am PC: Datum und die Kacheln der Bereiche (Manifest `dashboardTile`), jede auf ihrem festen Platz und in eigener Größe
 * (docs/VISION.md 6.6c und 6.11). Langes Drücken oder „Startseite bearbeiten“ öffnet den Bearbeiten-Modus auf der Seite selbst.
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

  const frame = useRef<HTMLDivElement>(null);
  const [columns, setColumns] = useState(2);
  useLayoutEffect(() => {
    const root = frame.current!;
    const measure = () => setColumns(Math.max(1, Math.floor((root.clientWidth + GAP) / (rem(TILE_REM) + GAP))));
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(root);
    return () => watch.disconnect();
  }, []);
  const spanOf = (size: TileSize, id: string): readonly [number, number] => (id === SEARCH_TILE ? [columns, 1] : tileSpan(size, columns));
  const save = (l: typeof layout, boxes: Boxes, added?: string) => ({
    tileSpots: withSpots(l.tileSpots, columns, boxes, added),
    tileOrder: mergeOrder(homeOrder(l.tileOrder, tiles.map((m) => m.id)), reading(boxes)),
  });
  const places = usePlaces<TileSize>({
    ids: shown.map((m) => m.id),
    spots: layout.tileSpots[columns],
    columns,
    sizeOf: (id) => tileSizeOf(itemOf(id), layout.tileSizes),
    sizesOf: (id) => itemOf(id).tileSizes ?? [],
    spanOf,
    rowPx: () => rem(ROW_REM) + GAP,
    editing,
    onEdit: edit.show,
    onSave: (boxes, size) => change((l) => ({ ...save(l, boxes), ...(size ? { tileSizes: { ...l.tileSizes, [size.id]: size.size } } : {}) })),
    nameOf: (id) => t(itemOf(id).title),
    sizeName: (size) => t(`home.size.${size}`),
  });
  const { grid, boxes, dom, dragged, pulled, held, selected } = places;
  useLeave(edit.open, () => (selected ? places.deselect() : edit.hide()), () => document.getElementById('main'));

  const doneRef = useRef<HTMLButtonElement>(null);
  const addRef = useRef<HTMLButtonElement>(null);
  const footRef = useRef<HTMLButtonElement>(null);
  const [resetting, setResetting] = useState(false);
  useEditFocus(editing, held, doneRef, () => footRef.current);

  const dim = cn('transition-opacity duration-150', editing && 'opacity-35');
  const canAdd = hidden.length > 0 || switchedOff.length > 0;

  return (
    <div ref={frame} className="max-w-4xl">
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
        <NewsCard />
        <ExportReminder />
      </div>
      <p aria-live="polite" className="sr-only">
        {places.said}
      </p>

      {tiles.length ? null : <EmptyState icon={Sprout} title={t('dashboard.empty.title')} text={t('dashboard.empty.text')} />}
      {tiles.length && !shown.length && !editing ? <EmptyState icon={EyeOff} title={t('dashboard.allHidden.title')} text={t('dashboard.allHidden.text')} /> : null}
      <ul
        ref={grid}
        aria-label={t('dashboard.tiles')}
        onDragStart={(event) => event.preventDefault()}
        style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
        className="relative grid gap-4 select-none [-webkit-touch-callout:none]"
      >
        {dom.map((id) => {
          const item = itemOf(id);
          return (
            <TileCell
              key={id}
              item={item}
              size={places.sizeOf(id)}
              box={boxes[id]!}
              columns={columns}
              places={places}
              dragged={dragged === id}
              pulled={pulled === id}
              selected={selected === id}
              editing={editing}
              // Solange der Finger noch auf der Kachel liegt, bleibt sie erreichbar, sonst bräche das Ziehen ab
              still={editing && !held}
              onSelect={() => places.toggle(id)}
              onHide={() => {
                places.deselect();
                setShown(id, false);
                doneRef.current?.focus({ preventScroll: true });
              }}
              onSize={(next) => places.resize(id, next)}
              now={now}
            />
          );
        })}
        {editing && canAdd ? (
          <li style={{ gridRow: rowsOf(boxes) + 1, gridColumn: 1 }} className="min-w-0">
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

      <ArrangeSheet open={add.open} onClose={add.hide} title={t('home.addTitle')} hint={t('home.icons.addHint')} opener={addRef} fallback={doneRef}>
        <AddList
          items={hidden}
          switchedOff={switchedOff}
          labelOf={(name) => t('home.edit.show', { name })}
          onAdd={(id) => {
            // Ans Ende, dort sucht man das Neue zuerst; alles andere bleibt an seinem Platz
            const next = placed([...dom, id], spotsOf(boxes), (x) => spanOf(x === id ? tileSizeOf(itemOf(id), layout.tileSizes) : places.sizeOf(x), x), columns);
            change((l) => ({
              ...save(l, next, id),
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
          places.deselect();
          change(() => TILES_START);
        }}
      />
    </div>
  );
}

function TileCell({
  item,
  size,
  box,
  columns,
  places,
  dragged,
  pulled,
  selected,
  editing,
  still,
  onSelect,
  onHide,
  onSize,
  now,
}: {
  item: HomeItem;
  size: TileSize;
  box: Box;
  columns: number;
  places: Places;
  dragged: boolean;
  pulled: boolean;
  selected: boolean;
  editing: boolean;
  still: boolean;
  onSelect: () => void;
  onHide: () => void;
  onSize: (size: TileSize) => void;
  now: Date;
}) {
  const name = t(item.title);
  const isSearch = item.id === SEARCH_TILE;
  const sizes = item.tileSizes ?? [];
  const Tile = item.dashboardTile;
  /** Beim Ziehen wird oft neu gezeichnet; der Inhalt nur, wenn sich seine Größe ändert */
  const content = useMemo(
    () =>
      isSearch ? (
        <SearchRow />
      ) : Tile ? (
        <Suspense fallback={<HomeTileSkeleton size={size} />}>
          <Tile size={size} />
        </Suspense>
      ) : null,
    [isSearch, Tile, size],
  );
  return (
    <li
      data-area={item.id}
      style={{ gridArea: `${box.r + 1} / ${box.c + 1} / span ${box.h} / span ${box.w}` }}
      className={cn('relative min-w-0', (dragged || pulled) && 'z-20')}
    >
      {/* Dieses Kind folgt beim Ziehen der Maus, das Feld selbst zeigt den Platz */}
      <div className={cn('relative h-full rounded-2xl', dragged && 'z-1 opacity-90 shadow-float')}>
        <div inert={still} className={cn('h-full', editing && '[&>div]:opacity-60 [&>section>*]:opacity-60')}>
          {content ?? <TodayTile now={now} size={size} />}
        </div>
        {still ? (
          <>
            <button
              type="button"
              aria-pressed={selected}
              aria-label={t('home.tile.choose', { name })}
              onClick={onSelect}
              className={cn(
                'absolute inset-0 rounded-2xl outline-none focus-visible:ring-3 focus-visible:ring-ring/50',
                isSearch && 'pc:max-w-xl',
                selected && 'inset-ring-2 inset-ring-primary',
              )}
            />
            {dragged || pulled ? null : (
              <>
                {selected ? (
                  <div data-no-drag className={cn('absolute z-1 mx-auto', isSearch ? 'inset-x-12 top-0.5 max-w-sm' : 'inset-x-2 bottom-14 bg-card py-2')}>
                    <SpotButtons places={places} />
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
                  </>
                ) : null}
                <RemoveButton label={t('home.edit.hide', { name })} onClick={onHide} className="-top-3.5 -left-3.5" />
              </>
            )}
          </>
        ) : null}
      </div>
      {dragged ? <Slot /> : null}
      {pulled ? <SizeTag>{t(`home.size.${size}`)}</SizeTag> : null}
      {editing && !dragged && sizes.length > 1 ? <Grips box={box} columns={columns} spans={sizes.map((s) => tileSpan(s, columns))} /> : null}
    </li>
  );
}
