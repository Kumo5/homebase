import { Suspense, useMemo, useRef } from 'react';
import { ChevronRight, PanelBottom, Pencil, Plus, Settings, SlidersHorizontal, Sprout } from 'lucide-react';
import { Link, useLocation, useNavigate } from 'react-router';
import { useExportDue } from '@/shared/db/useExportDue';
import { HouseholdSwitcher } from '@/shared/household/HouseholdSwitcher';
import { t } from '@/shared/i18n';
import { formatLongDate } from '@/shared/i18n/format';
import { useHistoryOverlay } from '@/shared/lib/useHistoryOverlay';
import { cn } from '@/shared/lib/utils';
import { useHiddenModules } from '@/shared/modules/hiddenModules';
import { fullOrder, mergeOrder, PHONE_COLUMNS, toggleId, type PhoneColumns } from '@/shared/modules/layout';
import { useLayout } from '@/shared/modules/LayoutProvider';
import { useModules } from '@/shared/modules/ModulesContext';
import { buildNavigation } from '@/shared/modules/navigation';
import type { ModuleManifest } from '@/shared/modules/types';
import { useData } from '@/shared/sync/DataProvider';
import { AddList, ArrangeSheet, RemoveButton, StepButtons, StepChoice } from '@/shared/ui/arranging';
import { Button } from '@/shared/ui/button';
import { EmptyState } from '@/shared/ui/empty-state';
import { ModuleIcon } from '@/shared/ui/module-icon';
import { PageHeader } from '@/shared/ui/page-header';
import { Switch } from '@/shared/ui/switch';
import { useArrange, useEditFocus, useLeave } from '@/shared/ui/useArrange';
import { SearchRow } from './SearchRow';
import { TodayCard } from './Today';

type HomeState = { overlay?: string; edit?: boolean } | null;

/**
 * Startseite am Handy wie ein Homescreen (docs/VISION.md 6.6b): alle Bereiche als Symbole, drei bis fünf je Zeile (6.6c), mit Zahlen und Punkten.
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

  const arrange = useArrange({
    saved,
    editing,
    onEdit: edit.show,
    onSave: (next) => change((l) => ({ phoneOrder: mergeOrder(fullOrder(l.phoneOrder, areas.map((m) => m.id)), next) })),
    nameOf: (id) => t(areas.find((m) => m.id === id)!.title),
  });
  const { grid, ids, dom, dragged, ghost, selected, said } = arrange;
  const look = LOOKS[layout.phoneColumns];

  const doneRef = useRef<HTMLButtonElement>(null);
  const addRef = useRef<HTMLButtonElement>(null);
  const footRef = useRef<HTMLButtonElement>(null);
  useEditFocus(editing, arrange.held, doneRef, () => footRef.current);

  const onTop = edit.open;
  useLeave(onTop, edit.hide, () => document.getElementById('main'));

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
      <ul ref={grid} aria-label={t('nav.allTitle')} style={{ '--icon': look.icon } as React.CSSProperties} className={cn('mt-3 grid', look.grid)}>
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
            look={look}
            onSelect={() => arrange.toggle(id)}
            onHide={() => {
              arrange.deselect();
              change((l) => ({ phoneHidden: toggleId(l.phoneHidden, id, true) }));
              doneRef.current?.focus({ preventScroll: true });
            }}
          />
        ))}
        {editing && canAdd ? (
          <li style={{ order: ids.length }} className="min-w-0">
            <button ref={addRef} type="button" aria-haspopup="dialog" aria-label={t('home.icons.add')} onClick={add.show} className={cn(iconBox, 'text-muted-foreground')}>
              <span aria-hidden className={cn('grid place-items-center border-2 border-dashed border-input', look.box)}>
                <Plus className="size-7" strokeWidth={1.9} />
              </span>
              {layout.phoneColumns === 5 ? null : <span className={cn(iconName, look.name)}>{t('home.icons.add')}</span>}
            </button>
          </li>
        ) : null}
      </ul>

      <div className={cn('mt-2', editing && 'sticky bottom-[calc(76px+env(safe-area-inset-bottom))] z-10')}>
        {editing ? (
          <div data-no-drag className="mb-2 flex items-center gap-3 rounded-xl bg-background pl-1">
            <span aria-hidden className="text-sm font-semibold text-muted-foreground">
              {t('home.columns')}
            </span>
            <StepChoice
              label={t('home.columns.label')}
              className="flex-1"
              options={PHONE_COLUMNS.map((n) => ({ value: n, text: String(n) }))}
              value={layout.phoneColumns}
              onChange={(n) => change(() => ({ phoneColumns: n }))}
            />
          </div>
        ) : null}
        {selected ? (
          <StepButtons arrange={arrange} />
        ) : (
          <Button
            ref={footRef}
            variant={editing ? 'outline' : 'ghost'}
            className={cn('mx-auto flex', !editing && 'text-muted-foreground')}
            aria-haspopup={editing ? 'dialog' : undefined}
            onClick={editing ? options.show : edit.show}
          >
            {editing ? <SlidersHorizontal aria-hidden /> : <Pencil aria-hidden />}
            {t(editing ? 'home.options' : 'home.edit')}
          </Button>
        )}
      </div>

      {dragged ? (
        <div ref={ghost} aria-hidden className="pointer-events-none fixed z-50 -translate-1/2 scale-110 rounded-xl bg-card shadow-float">
          <ModuleIcon icon={areas.find((m) => m.id === dragged)!.icon} accent={areas.find((m) => m.id === dragged)!.accent} size="lg" className={look.box} />
        </div>
      ) : null}

      <ArrangeSheet open={add.open} onClose={add.hide} title={t('home.icons.addTitle')} hint={t('home.icons.addHint')} opener={addRef} fallback={doneRef}>
        <AddList
          items={hidden}
          switchedOff={switchedOff}
          labelOf={(name) => t('home.edit.show', { name })}
          onAdd={(id) => {
            // Ans Ende, dort sucht man das Neue zuerst
            change((l) => ({
              phoneOrder: [...fullOrder(l.phoneOrder, areas.map((x) => x.id)).filter((x) => x !== id), id],
              phoneHidden: toggleId(l.phoneHidden, id, false),
            }));
            if (hidden.length === 1) add.hide();
          }}
        />
      </ArrangeSheet>

      <ArrangeSheet open={options.open} onClose={options.hide} title={t('home.options.title')} hint={t('home.options.hint')} opener={footRef} fallback={doneRef}>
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
            onClick={() => void navigate('/', { state: { overlay: 'areas', edit: true } })}
            className="flex min-h-14 w-full items-center gap-3 text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            <PanelBottom aria-hidden className="size-5 text-muted-foreground" />
            <span className="flex-1 font-medium">{t('home.options.bar')}</span>
            <ChevronRight aria-hidden className="size-5 text-muted-foreground" />
          </button>
        </div>
      </ArrangeSheet>
    </>
  );
}

const iconBox =
  'relative flex w-full flex-col items-center gap-1 rounded-2xl px-0.5 py-1.5 text-center outline-none select-none focus-visible:ring-3 focus-visible:ring-ring/50 [-webkit-touch-callout:none]';
const iconName = 'max-w-full truncate leading-[18px] font-medium';

/** Je Anzahl Symbole in einer Reihe: Größe des Symbols und der Schrift */
const LOOKS: Record<PhoneColumns, { grid: string; icon: string; box: string; name: string }> = {
  3: { grid: 'grid-cols-3 gap-y-1', icon: '72px', box: 'size-18 rounded-2xl [&>svg]:size-9', name: 'text-[15px]' },
  4: { grid: 'grid-cols-4', icon: '56px', box: 'size-14 rounded-xl', name: 'text-sm' },
  5: { grid: 'grid-cols-5', icon: '48px', box: 'size-12 rounded-xl [&>svg]:size-6', name: 'text-[12.5px]' },
};

function AreaIcon({
  area,
  order,
  editing,
  wiggles,
  marks,
  dragged,
  selected,
  look,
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
  look: (typeof LOOKS)[PhoneColumns];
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
          <ModuleIcon icon={area.icon} accent={area.accent} size="lg" className={look.box} />
        </span>
        <span className={cn(iconName, look.name)}>{name}</span>
        {Mark ? (
          <Suspense fallback={null}>
            {/* Je Haushalt neu: Sonst stünde nach dem Wechsel kurz noch die alte Zahl da */}
            <Mark key={householdId} show={marks} />
          </Suspense>
        ) : null}
      </Link>
      {editing && !dragged ? (
        <RemoveButton label={t('home.edit.hide', { name })} onClick={onHide} className="-top-2 left-[calc(50%-var(--icon)/2-22px)]" />
      ) : null}
    </li>
  );
}
