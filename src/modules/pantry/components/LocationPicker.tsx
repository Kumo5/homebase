import { Check, ChevronDown, Layers, MapPinOff, Plus, Warehouse } from 'lucide-react';
import { t } from '@/shared/i18n';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/shared/ui/sheet';
import type { LocationRow } from '../data/tables';
import type { LocationSummary } from '../data/views';
import { locationIcon } from './pantryStyle';

/** Gewählte Ansicht: ein Lagerort, „alle“ oder „ohne“ (Posten ohne Lagerort) */
export type LocationView = { kind: 'all' } | { kind: 'none' } | { kind: 'location'; location: LocationRow };

export function viewKey(view: LocationView): string {
  return view.kind === 'all' ? 'alle' : view.kind === 'none' ? 'ohne' : view.location.id;
}

export function viewName(view: LocationView): string {
  return view.kind === 'all' ? t('pantry.view.all') : view.kind === 'none' ? t('pantry.location.none') : view.location.name;
}

function ViewIcon({ view, className }: { view: LocationView; className?: string }) {
  const Icon = view.kind === 'all' ? Layers : view.kind === 'none' ? MapPinOff : locationIcon(view.location.icon);
  return <Icon aria-hidden className={cn('size-4 shrink-0 text-mod-pantry', className)} />;
}

/** Alle wählbaren Ansichten in Reihenfolge: Alle, Lagerorte, „Ohne Lagerort“ (nur wenn es solche Posten gibt) */
export function allViews(locations: readonly LocationRow[], hasLoose: boolean): LocationView[] {
  return [
    { kind: 'all' },
    ...locations.map((location) => ({ kind: 'location' as const, location })),
    ...(hasLoose ? [{ kind: 'none' as const }] : []),
  ];
}

/**
 * Handy/Tablet: Knopf mit dem gewählten Lagerort; öffnet die Übersicht aller Lagerorte (wie „Alle Listen“ im Einkauf).
 */
export function LocationPickerButton({ view, onOpen }: { view: LocationView; onOpen: () => void }) {
  return (
    // rechts Platz für das Sync-Symbol oben rechts (AppShell)
    <div className="mr-10 lg:hidden">
      <button
        type="button"
        onClick={onOpen}
        aria-label={t('pantry.view.open', { name: viewName(view) })}
        className="flex min-h-11 max-w-full items-center gap-2 rounded-full border border-border bg-card py-1.5 pr-3 pl-4 text-[15px] font-medium transition-colors hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
      >
        <ViewIcon view={view} />
        <span className="truncate">{viewName(view)}</span>
        <ChevronDown aria-hidden className="size-4 shrink-0 text-muted-foreground" />
      </button>
    </div>
  );
}

/** Zeile in Übersicht und Seitenleiste: Name, Anzahl Posten, oranger Punkt wenn dort etwas bald abläuft */
function ViewRowContent({ view, summary, active }: { view: LocationView; summary: LocationSummary | undefined; active: boolean }) {
  const count = summary?.count ?? 0;
  return (
    <>
      <ViewIcon view={view} />
      <span className={cn('min-w-0 flex-1 break-words', active && 'font-semibold')}>{viewName(view)}</span>
      {summary?.attention ? (
        <span className="size-2.5 shrink-0 rounded-full bg-prio-orange" aria-label={t('pantry.view.attention')} role="img" />
      ) : null}
      {count ? (
        <span
          className={cn('shrink-0 text-sm tabular-nums', active ? 'font-semibold text-mod-pantry' : 'text-muted-foreground')}
          aria-label={t('pantry.view.count', { count })}
        >
          {count}
        </span>
      ) : null}
    </>
  );
}

/** Blatt „Alle Lagerorte“: antippen = wechseln; dazu neuer Lagerort und Verwalten */
export function LocationOverviewSheet({
  open,
  views,
  active,
  summaries,
  onOpenChange,
  onSelect,
  onNew,
  onManage,
}: {
  open: boolean;
  views: readonly LocationView[];
  active: LocationView;
  summaries: ReadonlyMap<string, LocationSummary>;
  onOpenChange: (open: boolean) => void;
  onSelect: (view: LocationView) => void;
  /** fehlt für Gäste (nur ansehen, Phase 7b): dann kein Knopf */
  onNew?: () => void;
  onManage?: () => void;
}) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="bottom"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          (event.currentTarget as HTMLElement | null)?.focus();
        }}
        className="mx-auto max-h-[85dvh] w-full max-w-lg overflow-y-auto sm:rounded-b-none"
      >
        <div className="flex flex-col gap-4 px-4 pb-4">
          <SheetHeader className="px-0 pb-0">
            <SheetTitle className="text-[19px] font-semibold">{t('pantry.view.allLocations')}</SheetTitle>
            <SheetDescription>{t('pantry.view.overviewHint')}</SheetDescription>
          </SheetHeader>
          <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">
            {views.map((view) => {
              const key = viewKey(view);
              const isActive = key === viewKey(active);
              return (
                <li key={key}>
                  <button
                    type="button"
                    onClick={() => onSelect(view)}
                    aria-current={isActive ? 'page' : undefined}
                    className={cn(
                      'flex min-h-12 w-full items-center gap-3 px-4 py-2 text-left transition-colors hover:bg-muted focus-visible:bg-muted focus-visible:outline-none',
                      isActive && 'bg-mod-pantry/12',
                    )}
                  >
                    <ViewRowContent view={view} summary={summaries.get(key)} active={isActive} />
                    {isActive ? <Check aria-label={t('pantry.view.active')} className="size-4 shrink-0 text-mod-pantry" /> : null}
                  </button>
                </li>
              );
            })}
          </ul>
          {onNew && onManage ? (
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-between">
              <Button type="button" variant="outline" onClick={onManage}>
                <Warehouse />
                {t('pantry.locations.manage')}
              </Button>
              <Button type="button" onClick={onNew}>
                <Plus />
                {t('pantry.locations.new')}
              </Button>
            </div>
          ) : null}
        </div>
      </SheetContent>
    </Sheet>
  );
}

/** PC (ab 1024 px): Lagerorte als Spalte links, wie die Listen im Einkauf */
export function LocationSwitcher({
  views,
  active,
  summaries,
  onSelect,
  onManage,
}: {
  views: readonly LocationView[];
  active: LocationView;
  summaries: ReadonlyMap<string, LocationSummary>;
  onSelect: (view: LocationView) => void;
  /** fehlt für Gäste (nur ansehen, Phase 7b): dann kein Knopf */
  onManage?: () => void;
}) {
  return (
    <nav aria-label={t('pantry.view.allLocations')} className="hidden lg:block">
      <div className="flex items-center justify-between gap-2 pb-2 pl-1">
        <h2 className="text-sm font-semibold text-muted-foreground">{t('pantry.locations.title')}</h2>
        {onManage ? (
          <button
            type="button"
            onClick={onManage}
            className="min-h-11 rounded-lg px-2 text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
          >
            {t('pantry.view.manageShort')}
          </button>
        ) : null}
      </div>
      <ul className="flex flex-col gap-1">
        {views.map((view) => {
          const key = viewKey(view);
          const isActive = key === viewKey(active);
          return (
            <li key={key}>
              <button
                type="button"
                onClick={() => onSelect(view)}
                aria-current={isActive ? 'page' : undefined}
                className={cn(
                  'flex min-h-11 w-full items-center gap-2 rounded-lg px-3 text-left text-[15px] font-medium transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none',
                  isActive ? 'bg-mod-pantry/12' : 'hover:bg-muted',
                )}
              >
                <ViewRowContent view={view} summary={summaries.get(key)} active={isActive} />
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
