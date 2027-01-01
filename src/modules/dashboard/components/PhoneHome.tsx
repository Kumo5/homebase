import { useEffect, useMemo, useRef, useState } from 'react';
import { Pencil, Plus, Search, Settings, Sun } from 'lucide-react';
import { Link, useLocation, useNavigate } from 'react-router';
import { useExportDue } from '@/shared/db/useExportDue';
import { HouseholdSwitcher } from '@/shared/household/HouseholdSwitcher';
import { t } from '@/shared/i18n';
import { formatShortWeekday } from '@/shared/i18n/format';
import { device } from '@/shared/lib/device';
import { useHistoryOverlay } from '@/shared/lib/useHistoryOverlay';
import { useMediaQuery } from '@/shared/lib/useMediaQuery';
import { cn } from '@/shared/lib/utils';
import { useHiddenModules } from '@/shared/modules/hiddenModules';
import {
  ADD_ITEM,
  changeHome,
  homeLayout,
  mergeOrder,
  PAD_COLUMNS,
  PAD_EXTRA,
  PAD_RESET,
  PHONE_COLUMNS,
  PHONE_START,
  phoneOrderOf,
  phoneSizeOf,
  phoneSizes,
  SEARCH_TILE,
  TODAY_TILE,
  toggleId,
  type HomeLayout,
  type PhoneSize,
} from '@/shared/modules/layout';
import { useLayout } from '@/shared/modules/LayoutProvider';
import { useModules } from '@/shared/modules/ModulesContext';
import { buildNavigation } from '@/shared/modules/navigation';
import type { ModuleManifest } from '@/shared/modules/types';
import { SEARCH_PATH } from '@/shared/search/types';
import { AddList, ArrangeSheet } from '@/shared/ui/arranging';
import { Button } from '@/shared/ui/button';
import { NewsCard } from '@/shared/welcome/NewsCard';
import { ConfirmDialog } from '@/shared/ui/confirm-dialog';
import { useEditFocus, useLeave } from '@/shared/ui/useArrange';
import { placed, reading, rowsOf, spotsOf, withSpots, type Boxes } from '../data/places';
import { isThin, phoneSpan } from '../data/resize';
import { HomeCell, lookOf, type PhoneItem } from './HomeCell';
import { HomeMenu, type MenuTarget } from './HomeMenu';
import { PhoneEditPanel } from './PhoneEditPanel';
import { QuickAddSheet, useOffers } from './SearchRow';
import { usePlaces } from './usePlaces';

const SEARCH: PhoneItem = { id: SEARCH_TILE, title: 'search.title', icon: Search, accent: 'default', path: SEARCH_PATH, hasWidget: false };
const TODAY: PhoneItem = { id: TODAY_TILE, title: 'today.title', icon: Sun, accent: 'default', hasWidget: false };
const ADD: PhoneItem = { id: ADD_ITEM, title: 'quickAdd.title', icon: Plus, accent: 'default', hasWidget: false };
const itemFor = (m: ModuleManifest): PhoneItem => ({ ...m, hasWidget: Boolean(m.homeWidget) });

/** iPad und Tablets haben ihre eigene Anordnung */
const kind = device() === 'pad' ? 'pad' : 'phone';

/**
 * Startseite auf Handy und iPad wie ein Homescreen (docs/VISION.md 6.6d und 6.6e): Bereiche als Symbole oder Widgets, dazu Suche, „Heute“ und „Neu“ als gleichwertige
 * Elemente. Langes Drücken auf ein Element öffnet ein Menü, zieht man dabei weiter oder drückt daneben, beginnt das Bearbeiten auf der Seite selbst.
 * Die Elemente bleiben dabei dieselben, sonst verlöre der Finger seines.
 *
 * Jedes Element hat seinen festen Platz, je Spaltenzahl eigens gespeichert (docs/VISION.md 6.11). Das iPad hat seine eigene Anordnung und mehr Spalten
 * (quer zwei mehr). Ist die App dort im geteilten Bildschirm schmal, stehen vier Spalten wie am Handy da.
 */
export function PhoneHome({ now }: { now: Date }) {
  const modules = useModules();
  const { hidden: off } = useHiddenModules();
  const { layout, change } = useLayout();
  const home = homeLayout(layout, kind);
  const changeOwn = (next: (current: HomeLayout) => Partial<HomeLayout>) => change((l) => changeHome(l, kind, next(homeLayout(l, kind))));
  const fits = useMediaQuery('(min-width: 40rem)');
  const across = useMediaQuery('(min-width: 60rem) and (orientation: landscape)');
  const roomy = kind === 'pad' && fits;
  const overlayNow = (useLocation().state as { overlay?: string } | null)?.overlay;
  const menu = useHistoryOverlay('home-menu');
  const edit = useHistoryOverlay('home-edit', 'home-menu');
  const add = useHistoryOverlay('home-add');
  const quick = useHistoryOverlay('quick-add');
  const editing = edit.open || add.open;
  const exportDue = useExportDue();
  const offers = useOffers();

  const areas = useMemo(() => buildNavigation(modules, off, layout).areas, [modules, off, layout]);
  const areaIds = areas.map((m) => m.id);
  const items = new Map([SEARCH, TODAY, ...areas.map(itemFor), ...(offers.length ? [ADD] : [])].map((item) => [item.id, item]));
  const order = phoneOrderOf(home.order, areaIds).filter((id) => items.has(id));
  const isShown = (id: string) => (id === TODAY_TILE ? home.today : !home.hidden.includes(id));
  const hidden = order.filter((id) => !isShown(id)).map((id) => items.get(id)!);
  const switchedOff = modules.filter((m) => m.hideable && off.has(m.id));
  const setShown = (id: string, on: boolean) => changeOwn((l) => (id === TODAY_TILE ? { today: on } : { hidden: toggleId(l.hidden, id, !on) }));

  /** gewählte Spalten; das schmale iPad-Fenster hat fest vier */
  const base = kind === 'pad' && !roomy ? 4 : home.columns;
  const columns = roomy && across ? base + PAD_EXTRA : base;
  const look = lookOf(roomy, base, columns);
  const canAdd = offers.length > 0;
  const sizesOf = (id: string) => phoneSizes(items.get(id)!, canAdd);
  const save = (l: HomeLayout, boxes: Boxes, added?: string) => ({
    spots: withSpots(l.spots, columns, boxes, added),
    order: mergeOrder(phoneOrderOf(l.order, areaIds), reading(boxes)),
  });

  const [target, setTarget] = useState<MenuTarget | null>(null);
  const places = usePlaces<PhoneSize>({
    ids: order.filter(isShown),
    spots: home.spots[columns],
    columns,
    sizeOf: (id) => phoneSizeOf(items.get(id)!, home.sizes, canAdd),
    sizesOf,
    spanOf: (size) => phoneSpan(size, columns, roomy),
    rowPx: () => parseInt(look.cell) + parseInt(look.gap),
    editing,
    onEdit: edit.show,
    onMenu: (id) => {
      const box = places.grid.current?.querySelector(`[data-area="${id}"]`)?.getBoundingClientRect();
      if (box) setTarget({ id, box });
      menu.show();
    },
    zone: () => document.getElementById('main'),
    // Ein Blatt ist offen, z. B. „Heute“ oder „Neu“
    blocked: Boolean(overlayNow),
    onSave: (boxes, size) => changeOwn((l) => ({ ...save(l, boxes), ...(size ? { sizes: { ...l.sizes, [size.id]: size.size } } : {}) })),
    nameOf: (id) => t(items.get(id)!.title),
    sizeName: (size) => t(`home.size.${size}`),
  });
  // Nach einem Neuladen steht das Menü noch im Verlauf, aber niemand weiß mehr, wozu es gehörte
  const { open: menuOpen, hide: hideMenu } = menu;
  useEffect(() => {
    if (menuOpen && !target) hideMenu();
  }, [menuOpen, target, hideMenu]);
  const { grid, boxes, dom, sizeOf, dragged, pulled, held, selected, said } = places;
  /** Eine Reihe nur aus Leisten ist flacher, alle anderen sind gleich hoch */
  const rows = Array.from({ length: rowsOf(boxes) }, (_, r) => (dom.every((id) => isThin(sizeOf(id)) || r < boxes[id]!.r || r >= boxes[id]!.r + boxes[id]!.h) ? 'minmax(48px,auto)' : 'minmax(var(--cell),auto)'));

  const navigate = useNavigate();
  const [quickFirst, setQuickFirst] = useState<string | null>(null);
  const openAdd = (area: ModuleManifest | null, opener: HTMLElement) => {
    if (area && 'to' in area.quickAdd!) return void navigate(area.quickAdd.to);
    plusRef.current = opener;
    setQuickFirst(area?.id ?? null);
    quick.show();
  };

  const doneRef = useRef<HTMLButtonElement>(null);
  const addRef = useRef<HTMLButtonElement>(null);
  const footRef = useRef<HTMLButtonElement>(null);
  const plusRef = useRef<HTMLElement>(null);
  useEditFocus(editing, held, doneRef, () => footRef.current);
  // Ein Tipp ins Leere wählt erst ab, der nächste ist „Fertig“
  useLeave(edit.open, () => (selected ? places.deselect() : edit.hide()), () => document.getElementById('main'));
  const [resetting, setResetting] = useState(false);

  const hide = (id: string) => {
    places.deselect();
    setShown(id, false);
    if (editing) doneRef.current?.focus({ preventScroll: true });
  };
  const chosen = selected ? items.get(selected)! : null;

  return (
    <div className="select-none">
      {/* Beide Köpfe liegen im selben Feld: Beim Wechsel verrutscht nichts. „Fertig“ bleibt beim Scrollen oben stehen. */}
      <div
        className={cn(
          'grid *:[grid-area:1/1] in-data-cloud:pr-10',
          // Unten durchsichtig, sonst schnitte der Kopf die Minus-Knöpfe der ersten Reihe an
          editing &&
            'pointer-events-none sticky top-0 z-10 -mx-4 -mt-[calc(env(safe-area-inset-top)+var(--page-pad))] bg-[linear-gradient(var(--background)_calc(100%-16px),transparent)] px-4 pt-[calc(env(safe-area-inset-top)+var(--page-pad))] in-data-cloud:pr-14',
        )}
      >
        <header inert={editing} className={cn('flex min-w-0 items-start gap-2 pb-5', editing && 'opacity-0')}>
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3">
            <h1 className="flex min-h-11 items-center text-[17px] font-semibold">
              <span className="in-data-cloud:hidden">{formatShortWeekday(now, 'long')}</span>
              <span className="hidden in-data-cloud:inline">{formatShortWeekday(now, 'short')}</span>
            </h1>
            <HouseholdSwitcher pill />
          </div>
          <Button asChild variant="ghost" size="icon" className="relative -mr-2 text-muted-foreground">
            <Link to="/einstellungen" aria-label={t(exportDue ? 'home.settings.export' : 'module.settings')} title={t('module.settings')}>
              <Settings aria-hidden className="size-[22px]" />
              {exportDue ? <span aria-hidden className="absolute top-2 right-2 size-[11px] rounded-full bg-prio-orange ring-2 ring-background" /> : null}
            </Link>
          </Button>
        </header>
        {editing ? (
          <div className="flex items-center pointer-events-auto justify-between gap-4 self-start">
            <h1 className="min-w-0 text-[19px] leading-tight font-semibold">{t('home.edit')}</h1>
            <Button ref={doneRef} className="shrink-0" onClick={edit.hide}>
              {t('common.done')}
            </Button>
          </div>
        ) : null}
      </div>

      {/* Bleibt beim Bearbeiten stehen, sonst verrutschte das Raster unter dem Finger */}
      <div inert={editing} className={cn('transition-opacity duration-150', editing && 'opacity-35')}>
        <NewsCard />
      </div>

      {editing ? <p className="sr-only">{t(kind === 'pad' ? 'home.icons.hint.pad' : 'home.icons.hint')}</p> : null}
      <p aria-live="polite" className="sr-only">
        {said}
      </p>

      {dom.length || editing ? null : <p className="text-muted-foreground">{t('home.icons.none')}</p>}
      <ul
        ref={grid}
        aria-label={t('home.elements')}
        onDragStart={(event) => event.preventDefault()}
        style={{ '--icon': look.icon, '--cell': look.cell, '--gap': look.gap, gridTemplateRows: rows.join(' ') } as React.CSSProperties}
        className={cn('relative grid gap-y-(--gap) [-webkit-touch-callout:none]', look.grid)}
      >
        {dom.map((id) => (
          <HomeCell
            key={id}
            item={items.get(id)!}
            size={sizeOf(id)}
            sizes={sizesOf(id)}
            box={boxes[id]!}
            columns={columns}
            roomy={roomy}
            editing={editing}
            // Solange der Finger noch darauf liegt, bleibt der Inhalt erreichbar, sonst bräche das Ziehen ab
            still={editing && !held}
            marks={home.marks && !editing}
            dragged={dragged === id}
            pulled={pulled === id}
            selected={selected === id}
            look={look}
            now={now}
            offers={offers}
            onSelect={() => places.toggle(id)}
            onHide={() => hide(id)}
            onAdd={openAdd}
          />
        ))}
      </ul>

      {editing ? (
        // So hoch wie das Feld unten, damit sich auch die letzte Reihe darüber schieben lässt
        <div aria-hidden className="h-60" />
      ) : (
        <Button ref={footRef} variant="ghost" className="mx-auto mt-8 flex text-muted-foreground" onClick={edit.show}>
          <Pencil aria-hidden />
          {t('home.edit')}
        </Button>
      )}

      {editing ? (
        <PhoneEditPanel
          away={Boolean(dragged ?? pulled)}
          places={places}
          chosen={chosen}
          size={chosen ? sizeOf(chosen.id) : null}
          sizes={chosen ? sizesOf(chosen.id) : []}
          onSize={(size) => places.resize(chosen!.id, size)}
          choices={kind === 'phone' ? PHONE_COLUMNS : roomy ? PAD_COLUMNS : []}
          columns={home.columns}
          onColumns={(n) => changeOwn(() => ({ columns: n }))}
          marks={home.marks}
          onMarks={(on) => changeOwn(() => ({ marks: on }))}
          resetLabel={t(kind === 'pad' ? 'home.reset.padButton' : 'home.reset')}
          hiddenCount={hidden.length}
          canAdd={hidden.length > 0 || switchedOff.length > 0}
          addRef={addRef}
          onAdd={add.show}
          onReset={() => setResetting(true)}
        />
      ) : null}

      <HomeMenu
        open={menu.open}
        target={target}
        item={target ? (items.get(target.id) ?? null) : null}
        size={target && boxes[target.id] ? sizeOf(target.id) : null}
        sizes={target && items.has(target.id) ? sizesOf(target.id) : []}
        onClose={menu.hide}
        onSize={(size) => target && places.resize(target.id, size)}
        onHide={() => target && hide(target.id)}
        onEdit={edit.show}
      />
      <QuickAddSheet offers={offers} open={quick.open && offers.length > 0} onClose={quick.hide} openerRef={plusRef} first={quickFirst} />
      <ArrangeSheet open={add.open} onClose={add.hide} title={t('home.addTitle')} hint={t('home.icons.addHint')} opener={addRef} fallback={doneRef}>
        <AddList
          items={hidden}
          switchedOff={switchedOff}
          labelOf={(name) => t('home.edit.show', { name })}
          onAdd={(id) => {
            // Ans Ende, dort sucht man das Neue zuerst; alles andere bleibt an seinem Platz
            const next = placed([...dom, id], spotsOf(boxes), (x) => phoneSpan(x === id ? phoneSizeOf(items.get(id)!, home.sizes, canAdd) : sizeOf(x), columns, roomy), columns);
            changeOwn((l) => ({ ...(id === TODAY_TILE ? { today: true } : { hidden: toggleId(l.hidden, id, false) }), ...save(l, next, id) }));
            if (hidden.length === 1) add.hide();
          }}
        />
      </ArrangeSheet>
      <ConfirmDialog
        open={resetting}
        onOpenChange={setResetting}
        title={t(kind === 'pad' ? 'home.reset.padTitle' : 'home.reset.title')}
        description={t(kind === 'pad' ? 'home.reset.pad' : 'home.reset.phone')}
        confirmLabel={t(kind === 'pad' ? 'home.reset.padButton' : 'home.reset')}
        onConfirm={() => {
          places.deselect();
          change(() => (kind === 'pad' ? PAD_RESET : PHONE_START));
        }}
      />
    </div>
  );
}
