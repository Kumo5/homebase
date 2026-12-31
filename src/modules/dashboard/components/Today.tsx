import { Suspense, useCallback, useMemo, useRef, useState, type ReactNode } from 'react';
import { Sun } from 'lucide-react';
import { format } from 'date-fns';
import { Link } from 'react-router';
import { t } from '@/shared/i18n';
import { fit } from '@/shared/lib/fit';
import { useHistoryOverlay } from '@/shared/lib/useHistoryOverlay';
import { cn } from '@/shared/lib/utils';
import { accentClasses } from '@/shared/modules/accent';
import { useHiddenModules } from '@/shared/modules/hiddenModules';
import { useModules } from '@/shared/modules/ModulesContext';
import type { ModuleManifest, TileProps, TodayPoint, TodaySourceProps } from '@/shared/modules/types';
import { HomeTile, HomeTileSkeleton, TileFrame, TileList, TileLock, TileNote } from '@/shared/ui/home-tile';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/shared/ui/sheet';
import { pointsNow, TODAY_MAX } from '../data/today';

type AreaPoint = TodayPoint & { area: ModuleManifest };

/** Ein Bereich meldet seine Punkte; `id` bleibt fest, damit die Meldung nicht bei jedem Zeichnen neu läuft */
function Source({ area, tomorrow, onChange }: { area: ModuleManifest; tomorrow: boolean; onChange: (id: string, points: TodayPoint[] | null) => void }) {
  const { id } = area;
  const report = useCallback<TodaySourceProps['onPoints']>((points) => onChange(id, points), [id, onChange]);
  const Points = area.todaySource!;
  return <Points onPoints={report} tomorrow={tomorrow} />;
}

/** Die Punkte aller Bereiche (Manifest `todaySource`), heute oder morgen. `sources` muss mit gezeichnet werden; points = null, solange noch etwas lädt */
function useTodayPoints(now: Date, tomorrow = false): { points: AreaPoint[] | null; areas: ModuleManifest[]; sources: ReactNode } {
  const modules = useModules();
  const { hidden } = useHiddenModules();
  const [found, setFound] = useState<Record<string, TodayPoint[] | null>>({});
  const onChange = useCallback((id: string, points: TodayPoint[] | null) => setFound((all) => ({ ...all, [id]: points })), []);
  const areas = useMemo(() => modules.filter((m) => m.todaySource && !hidden.has(m.id)), [modules, hidden]);
  const time = format(now, "yyyy-MM-dd'T'HH:mm");
  const points = useMemo(() => {
    if (areas.some((m) => !found[m.id])) return null;
    const byKey = new Map(areas.flatMap((area) => found[area.id]!.map((p) => [p, area] as const)));
    return pointsNow([...byKey.keys()], time).map((p) => ({ ...p, area: byKey.get(p)! }));
  }, [areas, found, time]);
  return {
    points,
    areas,
    sources: (
      <Suspense fallback={null}>
        {areas.map((area) => (
          <Source key={area.id} area={area} tomorrow={tomorrow} onChange={onChange} />
        ))}
      </Suspense>
    ),
  };
}

const row =
  'flex w-full min-w-0 items-center gap-2.5 rounded-xl px-2 text-left outline-none transition-colors hover:bg-muted/60 focus-visible:ring-3 focus-visible:ring-ring/50';

/** `tight`: Kachel am PC, eine Zeile von 44 px; auf Handy und iPad bricht ein langer Titel um */
function PointRow({ point, replace, tight = false, className, children }: { point: AreaPoint; replace?: boolean; tight?: boolean; className?: string; children?: ReactNode }) {
  return (
    <Link to={point.to} replace={replace} className={cn(row, tight ? 'h-11' : 'min-h-11 py-2', className)}>
      <PointText point={point} tight={tight} />
      {children}
    </Link>
  );
}

function PointText({ point, tight = false, sub }: { point: AreaPoint; tight?: boolean; sub?: string }) {
  const Icon = point.area.icon;
  return (
    <>
      <span aria-hidden className={cn('grid size-7 shrink-0 place-items-center rounded-[9px]', accentClasses[point.area.accent].soft)}>
        <Icon className={cn('size-[17px]', accentClasses[point.area.accent].text)} strokeWidth={1.9} />
      </span>
      <span className="min-w-0 flex-1">
        <span className={tight ? 'block truncate' : 'line-clamp-3 [overflow-wrap:anywhere]'}>
          <b className="font-semibold tabular-nums">{point.lead}</b> {point.text}
        </span>
        {sub ? <span className="block text-sm text-muted-foreground">{sub}</span> : null}
      </span>
      {point.private ? <TileLock label={t('today.private')} /> : null}
    </>
  );
}

function useTodaySheet(points: AreaPoint[] | null, tomorrow = false) {
  const overlay = useHistoryOverlay(tomorrow ? 'tomorrow' : 'today');
  /** „+N weitere“, dorthin kehrt der Fokus zurück */
  const opener = useRef<HTMLElement | null>(null);
  const sheet = (
    <Sheet ownStep open={overlay.open && Boolean(points)} onOpenChange={(open) => !open && overlay.hide()}>
      <SheetContent
        side="bottom"
        className="mx-auto max-h-[80dvh] w-full max-w-lg gap-0 outline-none"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          (event.currentTarget as HTMLElement | null)?.focus();
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          opener.current?.focus({ preventScroll: true });
        }}
      >
        <SheetHeader className="pr-14">
          <SheetTitle>{t(tomorrow ? 'today.tomorrow' : 'today.title')}</SheetTitle>
          <SheetDescription className="sr-only">{t('today.hint')}</SheetDescription>
        </SheetHeader>
        <div className="overflow-y-auto overscroll-contain px-2 pb-4">
          <ul>
            {points?.map((point) => (
              <li key={point.key}>
                {/* Ersetzt den Verlaufsschritt des Blatts: „Zurück“ führt danach zur Startseite */}
                <PointRow point={point} replace />
              </li>
            ))}
          </ul>
          {points?.length ? null : <p className="px-2 pb-3 text-muted-foreground">{t(tomorrow ? 'today.tomorrow.none' : 'today.none')}</p>}
        </div>
      </SheetContent>
    </Sheet>
  );
  const show = () => {
    opener.current = document.activeElement as HTMLElement | null;
    overlay.show();
  };
  return { show, sheet };
}

/**
 * „Heute“ auf Handy und iPad. Breit (`full`): eine kleine Pinnwand mit Platz für drei Zeilen, die bis fünf wächst. Zeile (`compact`): nur der nächste Punkt
 * und wie viele noch folgen; ein Tipp zeigt alle. Groß: darunter noch morgen. `columns`: In Breit stehen am iPad Termine und Aufgaben nebeneinander.
 */
export function TodayCard({ now, size, columns = false }: { now: Date; size: 'compact' | 'full' | 'large'; columns?: boolean }) {
  const { points, areas, sources } = useTodayPoints(now);
  const { show, sheet } = useTodaySheet(points);
  const { shown, more } = fit(points ?? [], TODAY_MAX, (p) => p.keep);
  const card = 'flex flex-col rounded-2xl border border-border bg-card p-2';
  if (size === 'compact') {
    const [next] = points ?? [];
    const rest = (points?.length ?? 0) - 1;
    return (
      <section aria-label={t('today.title')} className={cn(card, 'min-h-[calc(2.75rem+18px)] justify-center')}>
        {sources}
        {next && rest > 0 ? (
          <button type="button" aria-haspopup="dialog" onClick={show} className={cn(row, 'min-h-11 py-2')}>
            <PointText point={next} sub={t('today.more', { count: rest })} />
          </button>
        ) : next ? (
          <PointRow point={next} />
        ) : points ? (
          <NothingToday />
        ) : null}
        {sheet}
      </section>
    );
  }
  if (size === 'large') {
    return (
      <section aria-label={t('today.title')} className={cn(card, 'h-full gap-2')}>
        {sources}
        <DayPart title={t('today.title')} points={points} more={show} none={t('today.none')} />
        <Tomorrow now={now} />
        {sheet}
      </section>
    );
  }
  if (columns && areas.length > 1 && points?.length) {
    return (
      <section aria-label={t('today.title')} className={cn(card, 'h-full')}>
        {sources}
        <div className="grid grid-cols-2 gap-x-6">
          <TodayColumns points={points} areas={areas} more={show} wrap />
        </div>
        {sheet}
      </section>
    );
  }
  return (
    <section aria-label={t('today.title')} className={cn(card, 'h-full')}>
      {sources}
      {shown.length ? (
        <ul>
          {shown.map((point) => (
            <li key={point.key}>
              <PointRow point={point} />
            </li>
          ))}
        </ul>
      ) : points ? (
        <NothingToday />
      ) : null}
      {more ? (
        <button type="button" aria-haspopup="dialog" onClick={show} className={cn(row, 'min-h-11 pl-[46px] text-sm font-semibold text-muted-foreground')}>
          {t('today.more', { count: more })}
        </button>
      ) : null}
      {sheet}
    </section>
  );
}

/** So viele Zeilen haben Heute und Morgen je, wenn beide zu sehen sind */
const DAY_MAX = 4;

function Tomorrow({ now }: { now: Date }) {
  const { points, sources } = useTodayPoints(now, true);
  const { show, sheet } = useTodaySheet(points, true);
  return (
    <>
      {sources}
      {sheet}
      <DayPart title={t('today.tomorrow')} points={points} more={show} none={t('today.tomorrow.none')} />
    </>
  );
}

function DayPart({ title, points, more, none }: { title: string; points: AreaPoint[] | null; more: () => void; none: string }) {
  return (
    <section aria-label={title} className="flex min-h-0 flex-1 flex-col not-last:border-b not-last:border-border">
      <p className="px-3 pt-2 pb-1 font-semibold">{title}</p>
      {!points ? null : !points.length ? (
        <TileNote>{none}</TileNote>
      ) : (
        <TileList label={title} items={points} max={DAY_MAX} keep={(p) => p.keep} itemKey={(p) => p.key} more={more}>
          {(point) => <PointRow point={point} />}
        </TileList>
      )}
    </section>
  );
}

/** Je Bereich eine Spalte: links Termine, rechts Aufgaben. `wrap`: Lange Titel brechen um, dafür steht eine Zeile weniger da */
const TodayColumns = ({ points, areas, more, wrap = false }: { points: AreaPoint[]; areas: ModuleManifest[]; more: () => void; wrap?: boolean }) =>
  [...areas]
    .sort((a, b) => b.order - a.order)
    .map((area) => {
      const own = points.filter((p) => p.area.id === area.id);
      return (
        <section key={area.id} aria-label={t(area.title)} className="min-w-0">
          <p className="flex h-11 items-center px-3 text-sm font-semibold text-muted-foreground">{t(area.title)}</p>
          {own.length ? (
            <TileList label={t(area.title)} items={own} max={wrap ? 3 : 4} keep={(p) => p.keep} itemKey={(p) => p.key} more={more}>
              {(point) => <PointRow point={point} tight={!wrap} className="gap-3 rounded-lg px-3" />}
            </TileList>
          ) : (
            <TileNote>{t('today.noneOf')}</TileNote>
          )}
        </section>
      );
    });

const NothingToday = () => (
  <p className="m-auto flex items-center gap-2.5 text-[15px] font-medium text-muted-foreground">
    <Sun aria-hidden className="size-5" />
    {t('today.none')}
  </p>
);

/** Dieselbe Liste am PC als Kachel, so groß wie alle anderen */
export function TodayTile({ now, size }: { now: Date } & TileProps) {
  const { points, areas, sources } = useTodayPoints(now);
  const { show, sheet } = useTodaySheet(points);
  return (
    <>
      {points && size === 'wide' && areas.length > 1 ? (
        <TileFrame title={t('today.title')} icon={Sun} accent="default" size="wide">
          <div className="grid h-full grid-cols-2 gap-x-4">
            <TodayColumns points={points} areas={areas} more={show} />
          </div>
        </TileFrame>
      ) : points ? (
        <HomeTile
          title={t('today.title')}
          icon={Sun}
          accent="default"
          label={t('today.title')}
          items={points}
          keep={(p) => p.keep}
          itemKey={(p) => p.key}
          empty={t('today.none')}
          more={show}
        >
          {(point) => <PointRow point={point} tight className="gap-3 rounded-lg px-3" />}
        </HomeTile>
      ) : (
        <HomeTileSkeleton size={size} />
      )}
      {/* außerhalb des Rasters, sonst zählte es als Feld */}
      <div className="hidden">{sources}</div>
      {sheet}
    </>
  );
}
