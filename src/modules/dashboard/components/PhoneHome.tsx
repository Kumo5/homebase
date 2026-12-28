import { useEffect, useMemo, useRef, useState } from 'react';
import { Pencil, Plus, Search, Settings, Sun } from 'lucide-react';
import { Link, useLocation } from 'react-router';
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
import { AddList, ArrangeSheet, DragChip } from '@/shared/ui/arranging';
import { Button } from '@/shared/ui/button';
import { ConfirmDialog } from '@/shared/ui/confirm-dialog';
import { ModuleIcon } from '@/shared/ui/module-icon';
import { useArrange, useEditFocus, useGlide, useLeave } from '@/shared/ui/useArrange';
import { HomeCell, lookOf, PlusIcon, type PhoneItem } from './HomeCell';
import { HomeMenu, type MenuTarget } from './HomeMenu';
import { PhoneEditPanel } from './PhoneEditPanel';
import { QuickAddSheet, useOffers } from './SearchRow';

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
 * Das iPad hat seine eigene Anordnung, mehr Spalten (quer zwei mehr) und die Formen Breit und Groß. Ist die App dort im geteilten Bildschirm schmal,
 * stehen vier Spalten wie am Handy da; gespeichert bleibt, was gewählt war.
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
  const setSize = (id: string, size: PhoneSize) => changeOwn((l) => ({ sizes: { ...l.sizes, [id]: size } }));

  const [target, setTarget] = useState<MenuTarget | null>(null);
  const arrange = useArrange({
    saved: order.filter(isShown),
    editing,
    onEdit: edit.show,
    onMenu: (id) => {
      const box = arrange.grid.current?.querySelector(`[data-area="${id}"]`)?.getBoundingClientRect();
      if (box) setTarget({ id, box });
      menu.show();
    },
    zone: () => document.getElementById('main'),
    // Ein Blatt ist offen, z. B. „Heute“ oder „Neu“
    blocked: Boolean(overlayNow),
    onSave: (next) => changeOwn((l) => ({ order: mergeOrder(phoneOrderOf(l.order, areaIds), next) })),
    nameOf: (id) => t(items.get(id)!.title),
  });
  // Nach einem Neuladen steht das Menü noch im Verlauf, aber niemand weiß mehr, wozu es gehörte
  const { open: menuOpen, hide: hideMenu } = menu;
  useEffect(() => {
    if (menuOpen && !target) hideMenu();
  }, [menuOpen, target, hideMenu]);
  const { grid, ids, dom, dragged, held, ghost, selected, said } = arrange;
  /** gewählte Spalten; das schmale iPad-Fenster hat fest vier */
  const base = kind === 'pad' && !roomy ? 4 : home.columns;
  const columns = roomy && across ? base + PAD_EXTRA : base;
  const look = lookOf(roomy, base, columns);
  const sizeOf = (id: string) => phoneSizeOf(items.get(id)!, home.sizes, roomy);
  useGlide(grid, `${ids.join()} ${ids.map(sizeOf).join()} ${columns}`);

  const doneRef = useRef<HTMLButtonElement>(null);
  const addRef = useRef<HTMLButtonElement>(null);
  const footRef = useRef<HTMLButtonElement>(null);
  const plusRef = useRef<HTMLElement>(null);
  useEditFocus(editing, held, doneRef, () => footRef.current);
  useLeave(edit.open, edit.hide, () => document.getElementById('main'));
  const [resetting, setResetting] = useState(false);

  const hide = (id: string) => {
    arrange.deselect();
    setShown(id, false);
    if (editing) doneRef.current?.focus({ preventScroll: true });
  };
  const draggedItem = dragged ? items.get(dragged)! : null;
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

      {editing ? <p className="sr-only">{t(kind === 'pad' ? 'home.icons.hint.pad' : 'home.icons.hint')}</p> : null}
      <p aria-live="polite" className="sr-only">
        {said}
      </p>

      {ids.length || editing ? null : <p className="text-muted-foreground">{t('home.icons.none')}</p>}
      <ul
        ref={grid}
        aria-label={t('home.elements')}
        onDragStart={(event) => event.preventDefault()}
        style={{ '--icon': look.icon, '--cell': look.cell, '--gap': look.gap } as React.CSSProperties}
        className={cn('relative grid grid-flow-row-dense gap-y-(--gap) [-webkit-touch-callout:none]', look.grid)}
      >
        {dom.map((id) => (
          <HomeCell
            key={id}
            item={items.get(id)!}
            size={sizeOf(id)}
            order={ids.indexOf(id)}
            editing={editing}
            // Solange der Finger noch darauf liegt, bleibt der Inhalt erreichbar, sonst bräche das Ziehen ab
            still={editing && !held}
            marks={home.marks && !editing}
            dragged={dragged === id}
            selected={selected === id}
            look={look}
            pad={roomy}
            now={now}
            onSelect={() => arrange.toggle(id)}
            onHide={() => hide(id)}
            onOpen={id === ADD_ITEM ? quick.show : undefined}
            openRef={id === ADD_ITEM ? plusRef : undefined}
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
          away={Boolean(dragged)}
          arrange={arrange}
          chosen={chosen}
          size={chosen ? sizeOf(chosen.id) : null}
          onSize={(size) => {
            setSize(chosen!.id, size);
            arrange.say(t('home.size.changed', { name: t(chosen!.title), size: t(`home.size.${size}`) }));
          }}
          roomy={roomy}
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

      {draggedItem && dragged && sizeOf(dragged) === 'icon' ? (
        <div ref={ghost} aria-hidden className="pointer-events-none fixed z-50 -translate-1/2 scale-110 rounded-2xl bg-card shadow-float">
          {draggedItem.id === ADD_ITEM ? <PlusIcon className={look.box} /> : <ModuleIcon icon={draggedItem.icon} accent={draggedItem.accent} size="lg" className={look.box} />}
        </div>
      ) : draggedItem ? (
        <DragChip item={draggedItem} ghost={ghost} />
      ) : null}

      <HomeMenu
        open={menu.open}
        target={target}
        item={target ? (items.get(target.id) ?? null) : null}
        size={target && items.has(target.id) ? sizeOf(target.id) : null}
        roomy={roomy}
        onClose={menu.hide}
        onSize={(size) => target && setSize(target.id, size)}
        onHide={() => target && hide(target.id)}
        onEdit={edit.show}
      />
      <QuickAddSheet offers={offers} open={quick.open && offers.length > 0} onClose={quick.hide} openerRef={plusRef} />
      <ArrangeSheet open={add.open} onClose={add.hide} title={t('home.addTitle')} hint={t('home.icons.addHint')} opener={addRef} fallback={doneRef}>
        <AddList
          items={hidden}
          switchedOff={switchedOff}
          labelOf={(name) => t('home.edit.show', { name })}
          onAdd={(id) => {
            setShown(id, true);
            // Bereiche ans Ende, dort sucht man das Neue zuerst; Suche und „Heute“ bleiben, wo sie waren
            if (areaIds.includes(id)) changeOwn((l) => ({ order: [...phoneOrderOf(l.order, areaIds).filter((x) => x !== id), id] }));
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
          arrange.deselect();
          change(() => (kind === 'pad' ? PAD_RESET : PHONE_START));
        }}
      />
    </div>
  );
}
