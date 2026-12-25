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
import type { ModuleManifest, TodayPoint, TodaySourceProps } from '@/shared/modules/types';
import { HomeTile, HomeTileSkeleton, TileLock } from '@/shared/ui/home-tile';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/shared/ui/sheet';
import { pointsNow, TODAY_MAX } from '../data/today';

type AreaPoint = TodayPoint & { area: ModuleManifest };

/** Ein Bereich meldet seine Punkte; `id` bleibt fest, damit die Meldung nicht bei jedem Zeichnen neu läuft */
function Source({ area, onChange }: { area: ModuleManifest; onChange: (id: string, points: TodayPoint[] | null) => void }) {
  const { id } = area;
  const report = useCallback<TodaySourceProps['onPoints']>((points) => onChange(id, points), [id, onChange]);
  const Points = area.todaySource!;
  return <Points onPoints={report} />;
}

/** Die Punkte aller Bereiche (Manifest `todaySource`). `sources` muss mit gezeichnet werden; points = null, solange noch etwas lädt */
function useTodayPoints(now: Date): { points: AreaPoint[] | null; sources: ReactNode } {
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
    sources: (
      <Suspense fallback={null}>
        {areas.map((area) => (
          <Source key={area.id} area={area} onChange={onChange} />
        ))}
      </Suspense>
    ),
  };
}

const row =
  'flex h-11 w-full min-w-0 items-center gap-2.5 rounded-xl px-2 text-left outline-none transition-colors hover:bg-muted/60 focus-visible:ring-3 focus-visible:ring-ring/50';

function PointRow({ point, replace, className }: { point: AreaPoint; replace?: boolean; className?: string }) {
  const Icon = point.area.icon;
  return (
    <Link to={point.to} replace={replace} className={cn(row, className)}>
      <span aria-hidden className={cn('grid size-7 shrink-0 place-items-center rounded-[9px]', accentClasses[point.area.accent].soft)}>
        <Icon className={cn('size-[17px]', accentClasses[point.area.accent].text)} strokeWidth={1.9} />
      </span>
      <span className="min-w-0 flex-1 truncate">
        <b className="font-semibold tabular-nums">{point.lead}</b> {point.text}
      </span>
      {point.private ? <TileLock label={t('today.private')} /> : null}
    </Link>
  );
}

function useTodaySheet(points: AreaPoint[] | null) {
  const overlay = useHistoryOverlay('today');
  /** „+N weitere“, dorthin kehrt der Fokus zurück */
  const opener = useRef<HTMLElement | null>(null);
  const sheet = (
    <Sheet open={overlay.open && Boolean(points)} onOpenChange={(open) => !open && overlay.hide()}>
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
          <SheetTitle>{t('today.title')}</SheetTitle>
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
          {points?.length ? null : <p className="px-2 pb-3 text-muted-foreground">{t('today.none')}</p>}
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
 * Karte „Heute“ am Handy: eine kleine Pinnwand mit Platz für drei Zeilen, die bis fünf wächst. Die Spaltenzahl der Symbole
 * darunter ändert sich dadurch nie.
 */
export function TodayCard({ now, className }: { now: Date; className?: string }) {
  const { points, sources } = useTodayPoints(now);
  const { show, sheet } = useTodaySheet(points);
  const { shown, more } = fit(points ?? [], TODAY_MAX, (p) => p.keep);
  return (
    <section aria-label={t('today.title')} className={cn('flex min-h-[calc(8.25rem+10px)] flex-col rounded-2xl border border-border bg-card p-1', className)}>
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
        <p className="m-auto flex items-center gap-2.5 text-[15px] font-medium text-muted-foreground">
          <Sun aria-hidden className="size-5" />
          {t('today.none')}
        </p>
      ) : null}
      {more ? (
        <button type="button" aria-haspopup="dialog" onClick={show} className={cn(row, 'pl-[46px] text-sm font-semibold text-muted-foreground')}>
          {t('today.more', { count: more })}
        </button>
      ) : null}
      {sheet}
    </section>
  );
}

/** Dieselbe Liste auf iPad und PC als Kachel, so groß wie alle anderen */
export function TodayTile({ now }: { now: Date }) {
  const { points, sources } = useTodayPoints(now);
  const { show, sheet } = useTodaySheet(points);
  return (
    <>
      {points ? (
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
          {(point) => <PointRow point={point} className="gap-3 rounded-lg px-3" />}
        </HomeTile>
      ) : (
        <HomeTileSkeleton />
      )}
      {/* außerhalb des Rasters, sonst zählte es als Feld */}
      <div className="hidden">{sources}</div>
      {sheet}
    </>
  );
}
