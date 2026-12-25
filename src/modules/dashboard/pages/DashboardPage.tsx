import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { EyeOff, Pencil, Search, Settings, Sprout } from 'lucide-react';
import { Link } from 'react-router';
import { t } from '@/shared/i18n';
import { formatLongDate } from '@/shared/i18n/format';
import { HouseholdSwitcher } from '@/shared/household/HouseholdSwitcher';
import { useHistoryOverlay } from '@/shared/lib/useHistoryOverlay';
import { greeting } from '@/shared/lib/greeting';
import { useIsPhone } from '@/shared/lib/useMediaQuery';
import { cn } from '@/shared/lib/utils';
import { useHiddenModules } from '@/shared/modules/hiddenModules';
import { SEARCH_TILE, sortBySaved } from '@/shared/modules/layout';
import { useLayout } from '@/shared/modules/LayoutProvider';
import { useModules } from '@/shared/modules/ModulesContext';
import { Button } from '@/shared/ui/button';
import { ownDisplayName } from '@/shared/household/households';
import { useData } from '@/shared/sync/DataProvider';
import { EmptyState } from '@/shared/ui/empty-state';
import { PageHeader } from '@/shared/ui/page-header';
import { ExportReminder } from '../components/ExportReminder';
import { SearchRow } from '../components/SearchRow';
import { TILE_GRID, TilesList, TilesSheet, type HomeItem } from '../components/TilesEditor';

const SEARCH_ITEM: HomeItem = { id: SEARCH_TILE, title: 'quickAdd.tile', icon: Search, accent: 'default' };
/** Gäste haben kein Plus */
const SEARCH_ITEM_GUEST: HomeItem = { ...SEARCH_ITEM, title: 'search.title' };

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

/**
 * Startseite: Begrüßung, am Handy das Zahnrad zu den Einstellungen (sonst stehen sie in der Seitenleiste) und die Kacheln der Bereiche (Manifest `dashboardTile`) in der
 * eigenen Reihenfolge. „Startseite bearbeiten“ öffnet auf dem Handy ein Blatt mit Schaltern, sonst eine kompakte Liste.
 */
export default function DashboardPage() {
  const now = useNow();
  const { db, userId, householdId, canWrite } = useData();
  const displayName = useLiveQuery(() => ownDisplayName(db, householdId, userId), [db, householdId, userId]);
  const modules = useModules();
  const { hidden } = useHiddenModules();
  const { layout } = useLayout();
  const isPhone = useIsPhone();
  const edit = useHistoryOverlay('home-edit');

  // PC/Tablet: Beim Umschalten verschwindet der gedrückte Knopf, der Fokus wandert zum Gegenstück
  const openerRef = useRef<HTMLButtonElement>(null);
  const doneRef = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(edit.open);
  useEffect(() => {
    if (wasOpen.current === edit.open) return;
    wasOpen.current = edit.open;
    if (!isPhone) (edit.open ? doneRef : openerRef).current?.focus({ preventScroll: true });
  }, [edit.open, isPhone]);

  // Die Suche und alle Kacheln der Bereiche, die auf diesem Gerät nicht ganz ausgeblendet sind
  const tiles = useMemo(() => {
    const areas = modules.filter((m) => m.dashboardTile && !hidden.has(m.id)).sort((a, b) => a.order - b.order);
    return areas.length ? sortBySaved<HomeItem>([canWrite ? SEARCH_ITEM : SEARCH_ITEM_GUEST, ...areas], layout.tileOrder) : [];
  }, [modules, hidden, layout.tileOrder, canWrite]);
  const shown = tiles.filter((m) => !layout.hiddenTiles.includes(m.id));

  if (edit.open && !isPhone) {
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
      <PageHeader
        kicker={formatLongDate(now)}
        // Solange der Name noch gelesen wird, bleibt der Platz frei, sonst spränge die Zeile
        title={layout.name || displayName !== undefined ? greeting(now, layout.name ?? displayName ?? null) : '\u00a0'}
        topActions
        actions={
          <Button asChild variant="ghost" size="icon" className="text-muted-foreground md:hidden">
            <Link to="/einstellungen" aria-label={t('module.settings')} title={t('module.settings')}>
              <Settings aria-hidden />
            </Link>
          </Button>
        }
      />
      {/* Handy und Tablet: Wechsler hier; am PC steht er in der Seitenleiste */}
      <HouseholdSwitcher className="mb-5 lg:hidden" />
      <ExportReminder now={now} />
      {shown.length ? (
        <section aria-label={t('dashboard.tiles')} className={cn('grid gap-4', TILE_GRID)}>
          {shown.map((m) => {
            if (m.id === SEARCH_TILE) return <SearchRow key={m.id} />;
            const Tile = modules.find((x) => x.id === m.id)!.dashboardTile!;
            return (
              <Suspense key={m.id} fallback={<div className="h-32 rounded-2xl border border-border bg-card" aria-hidden />}>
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
        <Button
          ref={openerRef}
          variant="ghost"
          className="mx-auto mt-5 flex text-muted-foreground"
          onClick={() => {
            // Handy: Der Knopf steht ganz unten; nach oben, damit man die Kacheln über dem Blatt sieht
            if (isPhone) window.scrollTo({ top: 0 });
            edit.show();
          }}
        >
          <Pencil aria-hidden />
          {t('home.edit')}
        </Button>
      ) : null}
      <TilesSheet tiles={tiles} open={edit.open && isPhone} onClose={edit.hide} openerRef={openerRef} />
    </div>
  );
}
