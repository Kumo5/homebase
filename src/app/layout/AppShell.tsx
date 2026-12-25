import { Suspense, useMemo, useRef } from 'react';
import { Outlet, useLocation } from 'react-router';
import { Search } from 'lucide-react';
import { t } from '@/shared/i18n';
import { useHistoryOverlay } from '@/shared/lib/useHistoryOverlay';
import { useFadeOnChange } from '@/shared/lib/motion';
import { useIsPhone } from '@/shared/lib/useMediaQuery';
import { cn } from '@/shared/lib/utils';
import { useLayout } from '@/shared/modules/LayoutProvider';
import { buildNavigation } from '@/shared/modules/navigation';
import { useHiddenModules } from '@/shared/modules/hiddenModules';
import { useModules } from '@/shared/modules/ModulesContext';
import type { ModuleManifest } from '@/shared/modules/types';
import { HouseholdSwitcher } from '@/shared/household/HouseholdSwitcher';
import { SEARCH_PATH } from '@/shared/search/types';
import { SessionBanner, SyncAnnouncer, SyncIndicator } from '@/shared/sync/SyncIndicator';
import { AreasSheet } from './AreasSheet';
import { AllAreasButton, BottomNavItem, isInside, SideAllButton, SideNavItem, toItem } from './NavItem';
import { Logo } from './Logo';
import { useSearchKey } from './useSearchKey';

/**
 * App-Rahmen:
 * - Handy (< 768 px): Inhalt + untere Leiste („Start“, bis zu drei selbst gewählte Bereiche, „Alle“)
 * - Tablet (768–1023 px): schmale Seitenleiste nur mit Symbolen
 * - PC (≥ 1024 px): Seitenleiste mit Symbol und Namen
 * Seitenleiste: „Start“, „Suche“, selbst gewählte Bereiche, „Alle“ und fest ganz unten die Einstellungen.
 */
export function AppShell() {
  const modules = useModules();
  const { hidden } = useHiddenModules();
  const { layout } = useLayout();
  const nav = useMemo(() => buildNavigation(modules, hidden, layout), [modules, hidden, layout]);
  const { pathname, state } = useLocation();
  // Handy: Einstellungen und Suche gehören zur Startseite, also leuchtet währenddessen „Start“
  const atHome = pathname === '/' || pathname === SEARCH_PATH || nav.fromHome.some((m) => isInside(pathname, m.path));
  useSearchKey();
  const activeFor = (id: string) => (id === nav.start?.id ? atHome : undefined);

  const contentRef = useFadeOnChange<HTMLDivElement>(pathname);
  const isPhone = useIsPhone();
  const overlay = useHistoryOverlay('areas');
  const sheetOpen = overlay.open;
  const sheet = sheetOpen ? { close: overlay.hide } : undefined;
  const barRef = useRef<HTMLElement>(null);
  const sideRef = useRef<HTMLElement>(null);
  const shown = isPhone ? nav.bar : nav.side;
  const inOtherArea = nav.areas.some((m) => isInside(pathname, m.path) && !shown.includes(m));
  const searchItem = { path: SEARCH_PATH, label: t('search.title'), icon: Search, accent: 'default' as const, shortcut: '/' };
  const sideItem = (m: ModuleManifest) => sideRow(m.id, toItem(m));
  const sideRow = (key: string, item: ReturnType<typeof toItem>) => (
    <div key={key} className="shrink-0">
      <div className="lg:hidden">
        <SideNavItem item={item} compact active={sheetOpen ? false : undefined} sheet={sheet} />
      </div>
      <div className="hidden lg:block">
        <SideNavItem item={item} compact={false} active={sheetOpen ? false : undefined} sheet={sheet} />
      </div>
    </div>
  );

  return (
    <div className="min-h-dvh md:flex">
      <a
        href="#main"
        onClick={(e) => {
          e.preventDefault();
          document.getElementById('main')?.focus();
        }}
        className="sr-only z-50 rounded-md bg-primary px-4 py-2 text-primary-foreground focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        {t('app.skipToContent')}
      </a>

      {/* Seitenleiste ab Tablet. Bei offenem Blatt liegt sie darüber, nur ihre Punkte bleiben bedienbar */}
      <aside
        ref={sideRef}
        className={cn(
          'sticky top-0 hidden h-dvh shrink-0 flex-col gap-6 border-r border-border bg-background px-3 py-5 md:flex md:w-[76px] lg:w-64 lg:px-4 [@media(max-height:560px)]:gap-2 [@media(max-height:560px)]:py-2',
          sheetOpen && 'z-60',
        )}
      >
        <div className="flex items-center gap-2.5 px-1 lg:px-2">
          <Logo className="size-9 shrink-0" />
          <span className="hidden text-[17px] font-bold tracking-[0.02em] lg:inline">{t('app.name')}</span>
        </div>
        <HouseholdSwitcher className="hidden w-full lg:flex" />
        <nav aria-label={t('nav.main')} className={cn('flex min-h-0 flex-1 flex-col gap-2', sheetOpen && 'pointer-events-auto')}>
          {/* Reicht die Höhe nicht, rollen nur die Bereiche; die Einstellungen bleiben immer sichtbar */}
          <div className="-m-1 flex min-h-0 flex-1 scrollbar-none flex-col gap-1 overflow-y-auto overscroll-contain p-1">
            {nav.start ? sideItem(nav.start) : null}
            {sideRow('search', searchItem)}
            {nav.side.map(sideItem)}
            <SideAllButton active={sheetOpen || inOtherArea} open={sheetOpen} onClick={sheetOpen ? overlay.hide : overlay.show} />
          </div>
          <div className="border-t border-border pt-2">{nav.fromHome.map(sideItem)}</div>
        </nav>
        {/* Sync-Zustand unten in der Seitenleiste */}
        <SyncIndicator className="lg:hidden" />
        <SyncIndicator withLabel className="hidden lg:flex" />
      </aside>

      <main
        id="main"
        tabIndex={-1}
        // overflow-x-clip: Sicherheitsnetz, damit sich die Seite auf dem Handy nie seitlich verschieben lässt
        className="relative min-w-0 flex-1 overflow-x-clip px-4 pt-[calc(env(safe-area-inset-top)+24px)] pb-[calc(env(safe-area-inset-bottom)+104px)] outline-none sm:px-6 md:px-8 md:pt-10 md:pb-12 lg:px-12"
      >
        {/* Handy: Sync-Symbol oben rechts, über festen Kopfzeilen der Seiten (z. B. Einkaufsmodus) */}
        <SyncIndicator className="absolute top-[calc(env(safe-area-inset-top)+12px)] right-2 z-20 md:hidden" />
        <div className="mx-auto w-full max-w-5xl">
          <SessionBanner />
          <div ref={contentRef}>
            <Suspense fallback={<div className="h-40" aria-busy="true" />}>
              <Outlet />
            </Suspense>
          </div>
        </div>
      </main>

      <SyncAnnouncer />

      {/* Untere Leiste auf dem Handy. Bei offenem Blatt liegt sie darüber und bleibt bedienbar */}
      <nav
        ref={barRef}
        aria-label={t('nav.main')}
        className={cn(
          'fixed inset-x-0 bottom-0 border-t border-border pb-[env(safe-area-inset-bottom)] md:hidden',
          sheetOpen ? 'pointer-events-auto z-60 bg-card' : 'z-40 bg-card/95 backdrop-blur-md',
        )}
      >
        <div className="mx-auto flex max-w-lg justify-around px-2 pt-1.5 pb-1.5">
          {[...(nav.start ? [nav.start] : []), ...nav.bar].map((m) => (
            <BottomNavItem
              key={m.id}
              item={toItem(m)}
              active={sheetOpen ? false : activeFor(m.id)}
              sheet={sheet}
            />
          ))}
          <AllAreasButton
            active={sheetOpen || inOtherArea}
            open={sheetOpen}
            onClick={sheetOpen ? overlay.hide : overlay.show}
          />
        </div>
      </nav>
      <AreasSheet
        phone={isPhone}
        open={sheetOpen}
        adapt={Boolean((state as { adapt?: boolean } | null)?.adapt)}
        onClose={overlay.hide}
        areas={nav.areas}
        shown={shown}
        barRef={isPhone ? barRef : sideRef}
      />
    </div>
  );
}
