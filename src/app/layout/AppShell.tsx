import { Suspense, useEffect, useMemo, useRef } from 'react';
import { Outlet, useLocation } from 'react-router';
import { t } from '@/shared/i18n';
import { useHistoryOverlay } from '@/shared/lib/useHistoryOverlay';
import { useFadeOnChange } from '@/shared/lib/motion';
import { useIsPhone } from '@/shared/lib/useMediaQuery';
import { cn } from '@/shared/lib/utils';
import { useLayout } from '@/shared/modules/LayoutProvider';
import { buildNavigation } from '@/shared/modules/navigation';
import { useHiddenModules } from '@/shared/modules/hiddenModules';
import { useModules } from '@/shared/modules/ModulesContext';
import { HouseholdSwitcher } from '@/shared/household/HouseholdSwitcher';
import { SessionBanner, SyncAnnouncer, SyncIndicator } from '@/shared/sync/SyncIndicator';
import { AreasSheet } from './AreasSheet';
import { AllAreasButton, BottomNavItem, isInside, SideNavItem, toItem } from './NavItem';
import { Logo } from './Logo';

/**
 * App-Rahmen:
 * - Handy (< 768 px): Inhalt + untere Leiste („Start“, bis zu drei selbst gewählte Bereiche, „Alle“)
 * - Tablet (768–1023 px): schmale Seitenleiste nur mit Symbolen
 * - PC (≥ 1024 px): Seitenleiste mit Symbol und Namen
 */
export function AppShell() {
  const modules = useModules();
  const { hidden } = useHiddenModules();
  const { layout } = useLayout();
  const nav = useMemo(() => buildNavigation(modules, hidden, layout.bar), [modules, hidden, layout.bar]);
  const { pathname, state } = useLocation();
  // Die Einstellungen gehören zur Startseite (Zahnrad dort), also leuchtet währenddessen „Start“
  const atHome = pathname === '/' || nav.fromHome.some((m) => isInside(pathname, m.path));
  const sidebar = [...(nav.start ? [nav.start] : []), ...nav.areas];
  const activeFor = (id: string) => (id === nav.start?.id ? atHome : undefined);

  const contentRef = useFadeOnChange<HTMLDivElement>(pathname);
  const isPhone = useIsPhone();
  const overlay = useHistoryOverlay('areas');
  const sheetOpen = overlay.open && isPhone;
  const barRef = useRef<HTMLElement>(null);
  // Gedreht oder Fenster vergrößert: Das Blatt gibt es dort nicht, also auch seinen Verlaufsschritt zurücknehmen
  const { open: overlayOpen, hide: hideOverlay } = overlay;
  useEffect(() => {
    if (overlayOpen && !isPhone) hideOverlay();
  }, [overlayOpen, isPhone, hideOverlay]);
  const inOtherArea = nav.areas.some((m) => isInside(pathname, m.path) && !nav.bar.includes(m));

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

      {/* Seitenleiste ab Tablet */}
      <aside className="sticky top-0 hidden h-dvh shrink-0 flex-col gap-6 border-r border-border bg-background px-3 py-5 md:flex md:w-[76px] lg:w-64 lg:px-4">
        <div className="flex items-center gap-2.5 px-1 lg:px-2">
          <Logo className="size-9 shrink-0" />
          <span className="hidden text-[17px] font-bold tracking-[0.02em] lg:inline">{t('app.name')}</span>
        </div>
        <HouseholdSwitcher className="hidden w-full lg:flex" />
        <nav aria-label={t('nav.main')} className="flex flex-1 flex-col gap-1">
          {sidebar.map((m) => (
            <div key={m.id}>
              <div className="lg:hidden">
                <SideNavItem item={toItem(m)} compact active={activeFor(m.id)} />
              </div>
              <div className="hidden lg:block">
                <SideNavItem item={toItem(m)} compact={false} active={activeFor(m.id)} />
              </div>
            </div>
          ))}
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
              sheet={sheetOpen ? { close: overlay.hide } : undefined}
            />
          ))}
          <AllAreasButton
            active={sheetOpen || inOtherArea}
            open={sheetOpen}
            onClick={sheetOpen ? overlay.hide : overlay.show}
          />
        </div>
      </nav>
      <AreasSheet open={sheetOpen} adapt={Boolean((state as { adapt?: boolean } | null)?.adapt)} onClose={overlay.hide} areas={nav.areas} bar={nav.bar} barRef={barRef} />
    </div>
  );
}
