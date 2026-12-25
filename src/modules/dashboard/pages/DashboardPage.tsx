import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { EyeOff, Pencil, Search, Sprout, Sun } from 'lucide-react';
import { t } from '@/shared/i18n';
import { formatLongDate } from '@/shared/i18n/format';
import { HouseholdSwitcher } from '@/shared/household/HouseholdSwitcher';
import { useHistoryOverlay } from '@/shared/lib/useHistoryOverlay';
import { greeting } from '@/shared/lib/greeting';
import { useIsPhone } from '@/shared/lib/useMediaQuery';
import { cn } from '@/shared/lib/utils';
import { useHiddenModules } from '@/shared/modules/hiddenModules';
import { SEARCH_TILE, sortBySaved, TODAY_TILE } from '@/shared/modules/layout';
import { useLayout } from '@/shared/modules/LayoutProvider';
import { useModules } from '@/shared/modules/ModulesContext';
import { Button } from '@/shared/ui/button';
import { ownDisplayName } from '@/shared/household/households';
import { useData } from '@/shared/sync/DataProvider';
import { EmptyState } from '@/shared/ui/empty-state';
import { HomeTileSkeleton } from '@/shared/ui/home-tile';
import { PageHeader } from '@/shared/ui/page-header';
import { ExportReminder } from '../components/ExportReminder';
import { PhoneHome } from '../components/PhoneHome';
import { SearchRow } from '../components/SearchRow';
import { isShown, TILE_GRID, TilesList, type HomeItem } from '../components/TilesEditor';
import { TodayTile } from '../components/Today';

const SEARCH_ITEM: HomeItem = { id: SEARCH_TILE, title: 'quickAdd.tile', icon: Search, accent: 'default' };
/** Gäste haben kein Plus */
const SEARCH_ITEM_GUEST: HomeItem = { ...SEARCH_ITEM, title: 'search.title' };
const TODAY_ITEM: HomeItem = { id: TODAY_TILE, title: 'today.title', icon: Sun, accent: 'default' };

/** Uhrzeit, die mitläuft: Die App bleibt am Handy oft tagelang offen */
function useNow(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const update = () => document.visibilityState === 'visible' && setNow(new Date());
    const timer = setInterval(update, 60_000);
    document.addEventListener('visibilitychange', update);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', update);
    };
  }, []);
  return now;
}

/** Startseite: am Handy Symbole wie auf einem Homescreen, auf iPad und PC Kacheln. Die Anordnung ist getrennt gespeichert. */
export default function DashboardPage() {
  const now = useNow();
  const { db, userId, householdId } = useData();
  const { layout } = useLayout();
  const displayName = useLiveQuery(() => ownDisplayName(db, householdId, userId), [db, householdId, userId]);
  // Solange der Name noch gelesen wird, bleibt der Platz frei, sonst spränge die Zeile
  const title = layout.name || displayName !== undefined ? greeting(now, layout.name ?? displayName ?? null) : '\u00a0';
  return useIsPhone() ? <PhoneHome now={now} title={title} /> : <TilesHome now={now} title={title} />;
}

/**
 * iPad und PC: Begrüßung und die Kacheln der Bereiche (Manifest `dashboardTile`) in der eigenen Reihenfolge, alle gleich groß.
 * „Startseite bearbeiten“ öffnet eine kompakte Liste.
 */
function TilesHome({ now, title }: { now: Date; title: string }) {
  const { canWrite } = useData();
  const modules = useModules();
  const { hidden } = useHiddenModules();
  const { layout } = useLayout();
  const edit = useHistoryOverlay('home-edit');

  // Beim Umschalten verschwindet der gedrückte Knopf, der Fokus wandert zum Gegenstück
  const openerRef = useRef<HTMLButtonElement>(null);
  const doneRef = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(edit.open);
  useEffect(() => {
    if (wasOpen.current === edit.open) return;
    wasOpen.current = edit.open;
    (edit.open ? doneRef : openerRef).current?.focus({ preventScroll: true });
  }, [edit.open]);

  // Die Suche und alle Kacheln der Bereiche, die auf diesem Gerät nicht ganz ausgeblendet sind
  const tiles = useMemo(() => {
    const areas = modules.filter((m) => m.dashboardTile && !hidden.has(m.id)).sort((a, b) => a.order - b.order);
    return areas.length ? sortBySaved<HomeItem>([canWrite ? SEARCH_ITEM : SEARCH_ITEM_GUEST, TODAY_ITEM, ...areas], layout.tileOrder) : [];
  }, [modules, hidden, layout.tileOrder, canWrite]);
  const shown = tiles.filter((m) => isShown(layout, m.id));

  if (edit.open) {
    return (
      <div className="max-w-4xl">
        <PageHeader
          title={t('home.edit')}
          actions={
            <Button ref={doneRef} onClick={edit.hide}>
              {t('common.done')}
            </Button>
          }
        />
        <TilesList tiles={tiles} />
      </div>
    );
  }

  return (
    <div className="max-w-4xl">
      <PageHeader kicker={formatLongDate(now)} title={title} />
      {/* Tablet: Wechsler hier; am PC steht er in der Seitenleiste */}
      <HouseholdSwitcher className="mb-5 lg:hidden" />
      <ExportReminder />
      {shown.length ? (
        <section aria-label={t('dashboard.tiles')} className={cn('grid gap-4', TILE_GRID)}>
          {shown.map((m) => {
            if (m.id === SEARCH_TILE) return <SearchRow key={m.id} />;
            if (m.id === TODAY_TILE) return <TodayTile key={m.id} now={now} />;
            const Tile = modules.find((x) => x.id === m.id)!.dashboardTile!;
            return (
              <Suspense key={m.id} fallback={<HomeTileSkeleton />}>
                <Tile />
              </Suspense>
            );
          })}
        </section>
      ) : tiles.length ? (
        <EmptyState icon={EyeOff} title={t('dashboard.allHidden.title')} text={t('dashboard.allHidden.text')} />
      ) : (
        <EmptyState icon={Sprout} title={t('dashboard.empty.title')} text={t('dashboard.empty.text')} />
      )}
      {tiles.length ? (
        <Button ref={openerRef} variant="ghost" className="mx-auto mt-5 flex text-muted-foreground" onClick={edit.show}>
          <Pencil aria-hidden />
          {t('home.edit')}
        </Button>
      ) : null}
    </div>
  );
}
