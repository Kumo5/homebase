import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, ChevronRight, Minus, PanelBottom, Pencil, Plus, Settings, SlidersHorizontal, Sprout } from 'lucide-react';
import { Link, useLocation, useNavigate } from 'react-router';
import { useExportDue } from '@/shared/db/useExportDue';
import { HouseholdSwitcher } from '@/shared/household/HouseholdSwitcher';
import { t } from '@/shared/i18n';
import { formatLongDate } from '@/shared/i18n/format';
import { useHistoryOverlay } from '@/shared/lib/useHistoryOverlay';
import { cn } from '@/shared/lib/utils';
import { useHiddenModules } from '@/shared/modules/hiddenModules';
import { fullOrder, mergeOrder, toggleId } from '@/shared/modules/layout';
import { useLayout } from '@/shared/modules/LayoutProvider';
import { useModules } from '@/shared/modules/ModulesContext';
import { buildNavigation } from '@/shared/modules/navigation';
import type { ModuleManifest } from '@/shared/modules/types';
import { useData } from '@/shared/sync/DataProvider';
import { Button } from '@/shared/ui/button';
import { EmptyState } from '@/shared/ui/empty-state';
import { ModuleIcon } from '@/shared/ui/module-icon';
import { PageHeader } from '@/shared/ui/page-header';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/shared/ui/sheet';
import { moveKey } from '@/shared/ui/sortable';
import { Switch } from '@/shared/ui/switch';
import { SearchRow } from './SearchRow';
import { TodayCard } from './Today';
import { useIconDrag } from './useIconDrag';

type HomeState = { overlay?: string; edit?: boolean } | null;

/**
 * Startseite am Handy wie ein Homescreen (docs/VISION.md 6.6b): alle Bereiche als Symbole, vier je Zeile, mit Zahlen und Punkten.
 * Langes Drücken oder „Startseite bearbeiten“ öffnet den Bearbeiten-Modus auf der Seite selbst. Beim Wechsel verrutscht nichts, und die
 * Symbole bleiben dieselben Elemente, sonst verlöre der Finger seines.
 */
export function PhoneHome({ now, title }: { now: Date; title: string }) {
  const modules = useModules();
  const { hidden: off } = useHiddenModules();
  const { layout, change } = useLayout();
  const navigate = useNavigate();
  const state = useLocation().state as HomeState;
  const edit = useHistoryOverlay('home-edit');
  const add = useHistoryOverlay('home-add');
  const options = useHistoryOverlay('home-options');
  const editing = edit.open || add.open || options.open || Boolean(state?.edit);
  const exportDue = useExportDue();

  const areas = useMemo(() => {
    const all = buildNavigation(modules, off, layout).areas;
    const order = fullOrder(layout.phoneOrder, all.map((m) => m.id));
    return [...all].sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
  }, [modules, off, layout]);
  const hidden = areas.filter((m) => layout.phoneHidden.includes(m.id));
  const saved = areas.filter((m) => !hidden.includes(m)).map((m) => m.id);
  const switchedOff = modules.filter((m) => m.hideable && off.has(m.id));

  // Die neue Reihenfolge gilt sofort; sobald die gespeicherte zurückkommt, gilt diese
  const savedKey = saved.join();
  const [moved, setMoved] = useState<{ from: string; ids: string[] } | null>(null);
  if (moved && moved.from !== savedKey) setMoved(null);
  const ids = moved?.from === savedKey ? moved.ids : saved;
  /** beim Ziehen immer der letzte Stand, auch wenn noch nicht gezeichnet wurde */
  const live = useRef(ids);
  useEffect(() => {
    live.current = ids;
  });
  /** Reihenfolge im Dokument: beim Ziehen eingefroren, sichtbar ordnet dann nur CSS um */
  const [frozen, setFrozen] = useState<string[] | null>(null);
  const dom = frozen && frozen.length === ids.length && frozen.every((id) => ids.includes(id)) ? frozen : ids;

  const [selected, setSelected] = useState<string | null>(null);
  if (!editing && selected) setSelected(null);
  const [said, setSaid] = useState('');

  const save = (next: string[]) => {
    if (next.join() === savedKey) return;
    change((l) => ({ phoneOrder: mergeOrder(fullOrder(l.phoneOrder, areas.map((m) => m.id)), next) }));
  };

  const grid = useRef<HTMLUListElement>(null);
  const { dragged, ghost } = useIconDrag({
    grid,
    editing,
    onLongPress: edit.show,
    onMove: (id, over) => {
      setFrozen((f) => f ?? ids);
      live.current = moveKey(live.current, id, over);
      setMoved({ from: savedKey, ids: live.current });
    },
    onDrop: () => {
      setFrozen(null);
      setSelected(null);
      save(live.current);
    },
    onCancel: () => {
      setFrozen(null);
      setMoved(null);
    },
  });

  const step = (by: -1 | 1) => {
    const at = selected ? ids.indexOf(selected) : -1;
    const over = ids[at + by];
    if (!selected || !over) return;
    const next = moveKey(ids, selected, over);
    setMoved({ from: savedKey, ids: next });
    save(next);
    setSaid(t('home.icons.moved', { name: t(areas.find((m) => m.id === selected)!.title), place: at + by + 1, count: ids.length }));
  };

  const doneRef = useRef<HTMLButtonElement>(null);
  const addRef = useRef<HTMLButtonElement>(null);
  const footRef = useRef<HTMLButtonElement>(null);
  /** Über den Knopf geöffnet: Der Fokus geht mit. Beim langen Drücken bleibt er, wo er ist. */
  const viaButton = useRef(false);
  useEffect(() => {
    if (!viaButton.current) return;
    (editing ? doneRef : footRef).current?.focus({ preventScroll: true });
    if (!editing) viaButton.current = false;
  }, [editing]);

  // „Fertig“ geht auch mit einem Tipp ins Leere und mit Esc
  const leave = edit.hide;
  const onTop = edit.open;
  useEffect(() => {
    if (!onTop) return;
    const click = (event: MouseEvent) => {
      const target = event.target as Element;
      if (document.getElementById('main')?.contains(target) && !target.closest('a, button')) leave();
    };
    const key = (event: KeyboardEvent) => event.key === 'Escape' && !event.defaultPrevented && leave();
    document.addEventListener('click', click);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('click', click);
      document.removeEventListener('keydown', key);
    };
  }, [onTop, leave]);

  const dim = cn('transition-opacity duration-150', editing && 'opacity-35');
  const canAdd = hidden.length > 0 || switchedOff.length > 0;

  return (
    <>
      {/* Beide Köpfe liegen im selben Feld: Beim Wechsel ändert sich die Höhe nicht */}
      <div className="grid *:[grid-area:1/1]">
        <div className={cn('min-w-0', editing && 'invisible')}>
          <PageHeader
            kicker={formatLongDate(now)}
            title={title}
            topActions
            actions={
              <Button asChild variant="ghost" size="icon" className="relative text-muted-foreground">
                <Link to="/einstellungen" aria-label={t(exportDue ? 'home.settings.export' : 'module.settings')} title={t('module.settings')}>
                  <Settings aria-hidden />
                  {exportDue ? <span aria-hidden className="absolute top-2 right-2 size-[11px] rounded-full bg-prio-orange ring-2 ring-background" /> : null}
                </Link>
              </Button>
            }
          />
        </div>
        {editing ? (
          <div className="flex items-end justify-between gap-3 self-end pb-2.5">
            <h1 className="min-w-0 pb-2 text-[22px] leading-tight font-bold tracking-[-0.015em]">{t('home.edit')}</h1>
            <Button ref={doneRef} onClick={edit.hide}>
              {t('common.done')}
            </Button>
          </div>
        ) : null}
      </div>

      <div inert={editing} className={cn('flex flex-col items-start gap-2.5', dim)}>
        <HouseholdSwitcher />
        <div className="w-full">
          <SearchRow />
        </div>
        {layout.phoneToday ? <TodayCard now={now} className="w-full" /> : null}
      </div>

      {editing ? <p className="sr-only">{t('home.icons.hint')}</p> : null}
      <p aria-live="polite" className="sr-only">
        {said}
      </p>

      {areas.length || switchedOff.length ? null : <EmptyState icon={Sprout} title={t('dashboard.empty.title')} text={t('dashboard.empty.text')} />}
      {ids.length || editing ? null : <p className="px-1 pt-5 text-muted-foreground">{t('home.icons.none')}</p>}
      <ul ref={grid} aria-label={t('nav.allTitle')} className="mt-3 grid grid-cols-4">
        {dom.map((id) => (
          <AreaIcon
            key={id}
            area={areas.find((m) => m.id === id)!}
            order={ids.indexOf(id)}
            editing={editing}
            wiggles={onTop}
            marks={layout.phoneMarks && !editing}
            dragged={dragged === id}
            selected={selected === id}
            onSelect={() => setSelected(selected === id ? null : id)}
            onHide={() => {
              setSelected(null);
              change((l) => ({ phoneHidden: toggleId(l.phoneHidden, id, true) }));
              doneRef.current?.focus({ preventScroll: true });
            }}
          />
        ))}
        {editing && canAdd ? (
          <li style={{ order: ids.length }} className="min-w-0">
            <button ref={addRef} type="button" aria-haspopup="dialog" onClick={add.show} className={cn(iconBox, 'text-muted-foreground')}>
              <span aria-hidden className="grid size-14 place-items-center rounded-xl border-2 border-dashed border-input">
                <Plus className="size-7" strokeWidth={1.9} />
              </span>
              <span className={iconName}>{t('home.icons.add')}</span>
            </button>
          </li>
        ) : null}
      </ul>

      <div className={cn('mt-2', editing && 'sticky bottom-[calc(76px+env(safe-area-inset-bottom))] z-10')}>
        {selected ? (
          <div className="grid grid-cols-2 gap-2.5">
            <Button variant="outline" aria-disabled={ids.indexOf(selected) < 1} className="aria-disabled:opacity-50" onClick={() => step(-1)}>
              <ArrowLeft aria-hidden />
              {t('home.icons.before')}
            </Button>
            <Button variant="outline" aria-disabled={ids.indexOf(selected) >= ids.length - 1} className="aria-disabled:opacity-50" onClick={() => step(1)}>
              {t('home.icons.after')}
              <ArrowRight aria-hidden />
            </Button>
          </div>
        ) : (
          <Button
            ref={footRef}
            variant={editing ? 'outline' : 'ghost'}
            className={cn('mx-auto flex', !editing && 'text-muted-foreground')}
            aria-haspopup={editing ? 'dialog' : undefined}
            onClick={() => {
              if (editing) return options.show();
              viaButton.current = true;
              edit.show();
            }}
          >
            {editing ? <SlidersHorizontal aria-hidden /> : <Pencil aria-hidden />}
            {t(editing ? 'home.options' : 'home.edit')}
          </Button>
        )}
      </div>

      {dragged ? (
        <div ref={ghost} aria-hidden className="pointer-events-none fixed z-50 -translate-1/2 scale-110 rounded-xl bg-card shadow-float">
          <ModuleIcon icon={areas.find((m) => m.id === dragged)!.icon} accent={areas.find((m) => m.id === dragged)!.accent} size="lg" />
        </div>
      ) : null}

      <HomeSheet open={add.open} onClose={add.hide} title={t('home.icons.addTitle')} hint={t('home.icons.addHint')} opener={addRef} fallback={doneRef}>
        <ul className="grid gap-2">
          {hidden.map((m) => (
            <li key={m.id}>
              <button
                type="button"
                onClick={() => {
                  // Ans Ende, dort sucht man das Neue zuerst
                  change((l) => ({
                    phoneOrder: [...fullOrder(l.phoneOrder, areas.map((x) => x.id)).filter((id) => id !== m.id), m.id],
                    phoneHidden: toggleId(l.phoneHidden, m.id, false),
                  }));
                  if (hidden.length === 1) add.hide();
                }}
                aria-label={t('home.edit.show', { name: t(m.title) })}
                className={sheetRow}
              >
                <ModuleIcon icon={m.icon} accent={m.accent} size="sm" />
                <span className="flex-1 font-semibold">{t(m.title)}</span>
                <Plus aria-hidden className="size-5 text-muted-foreground" />
              </button>
            </li>
          ))}
          {switchedOff.length ? (
            <li>
              <button type="button" onClick={() => void navigate('/einstellungen', { state: { overlay: 'settings-areas' } })} className={sheetRow}>
                <span className="min-w-0 flex-1 py-2">
                  <span className="block font-semibold">{switchedOff.map((m) => t(m.title)).join(', ')}</span>
                  <span className="block text-sm text-muted-foreground">{t('home.icons.off')}</span>
                </span>
                <ChevronRight aria-hidden className="size-5 shrink-0 text-muted-foreground" />
              </button>
            </li>
          ) : null}
        </ul>
      </HomeSheet>

      <HomeSheet open={options.open} onClose={options.hide} title={t('home.options.title')} hint={t('home.options.hint')} opener={footRef} fallback={doneRef}>
        <div className="divide-y divide-border">
          <label className="flex min-h-14 cursor-pointer items-center gap-3">
            <span className="flex-1 font-medium">{t('home.options.marks')}</span>
            <Switch checked={layout.phoneMarks} onCheckedChange={(on) => change(() => ({ phoneMarks: on }))} />
          </label>
          <label className="flex min-h-14 cursor-pointer items-center gap-3">
            <span className="flex-1 font-medium">{t('home.options.today')}</span>
            <Switch checked={layout.phoneToday} onCheckedChange={(on) => change(() => ({ phoneToday: on }))} />
          </label>
          <button
            type="button"
            onClick={() => void navigate('/', { state: { overlay: 'areas', adapt: true, edit: true } })}
            className="flex min-h-14 w-full items-center gap-3 text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            <PanelBottom aria-hidden className="size-5 text-muted-foreground" />
            <span className="flex-1 font-medium">{t('home.options.bar')}</span>
            <ChevronRight aria-hidden className="size-5 text-muted-foreground" />
          </button>
        </div>
      </HomeSheet>
    </>
  );
}

const iconBox =
  'relative flex w-full flex-col items-center gap-1 rounded-2xl px-0.5 py-1.5 text-center outline-none select-none focus-visible:ring-3 focus-visible:ring-ring/50 [-webkit-touch-callout:none]';
const iconName = 'max-w-full truncate text-sm leading-[18px] font-medium';
const sheetRow =
  'flex min-h-14 w-full items-center gap-3 rounded-xl border border-border bg-card px-3 text-left outline-none hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/50';

function AreaIcon({
  area,
  order,
  editing,
  wiggles,
  marks,
  dragged,
  selected,
  onSelect,
  onHide,
}: {
  area: ModuleManifest;
  order: number;
  editing: boolean;
  wiggles: boolean;
  marks: boolean;
  dragged: boolean;
  selected: boolean;
  onSelect: () => void;
  onHide: () => void;
}) {
  const name = t(area.title);
  const { householdId } = useData();
  const Mark = area.homeMark;
  return (
    <li data-area={area.id} style={{ order }} className="group/icon relative min-w-0">
      {/* Immer derselbe Link, auch beim Bearbeiten: Ein neues Element nähme dem Finger beim langen Drücken sein Symbol weg */}
      <Link
        to={area.path}
        draggable={false}
        role={editing ? 'button' : undefined}
        aria-pressed={editing ? selected : undefined}
        onClick={(event) => {
          if (!editing) return;
          event.preventDefault();
          onSelect();
        }}
        onKeyDown={(event) => {
          if (!editing || event.key !== ' ') return;
          event.preventDefault();
          onSelect();
        }}
        className={cn(iconBox, selected && 'bg-accent', dragged && 'opacity-30')}
      >
        <span
          style={{ animationDelay: `${-(order % 3) * 50}ms` }}
          className={cn('transition-transform duration-300 group-data-press/icon:scale-[.94]', wiggles && !dragged && 'motion-safe:wiggle')}
        >
          <ModuleIcon icon={area.icon} accent={area.accent} size="lg" />
        </span>
        <span className={iconName}>{name}</span>
        {Mark ? (
          <Suspense fallback={null}>
            {/* Je Haushalt neu: Sonst stünde nach dem Wechsel kurz noch die alte Zahl da */}
            <Mark key={householdId} show={marks} />
          </Suspense>
        ) : null}
      </Link>
      {editing && !dragged ? (
        <button
          type="button"
          data-no-drag
          onClick={onHide}
          aria-label={t('home.edit.hide', { name })}
          className="absolute -top-2 left-[calc(50%-50px)] z-1 grid size-11 place-items-center rounded-full outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          <span className="grid size-6 place-items-center rounded-full bg-foreground text-background ring-[2.5px] ring-background">
            <Minus aria-hidden className="size-4" strokeWidth={3} />
          </span>
        </button>
      ) : null}
    </li>
  );
}

function HomeSheet({
  open,
  onClose,
  title,
  hint,
  opener,
  fallback,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  hint: string;
  opener: React.RefObject<HTMLButtonElement | null>;
  /** falls es den Knopf nicht mehr gibt */
  fallback: React.RefObject<HTMLButtonElement | null>;
  children: React.ReactNode;
}) {
  return (
    <Sheet open={open} onOpenChange={(next) => !next && onClose()}>
      <SheetContent
        side="bottom"
        className="max-h-[80dvh] gap-0 outline-none"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          (event.currentTarget as HTMLElement | null)?.focus();
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          (opener.current ?? fallback.current)?.focus({ preventScroll: true });
        }}
      >
        <SheetHeader className="pr-14">
          <SheetTitle>{title}</SheetTitle>
          <SheetDescription>{hint}</SheetDescription>
        </SheetHeader>
        <div className="overflow-y-auto overscroll-contain px-4 pb-5">{children}</div>
      </SheetContent>
    </Sheet>
  );
}
