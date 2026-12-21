import { Suspense } from 'react';
import { Outlet, useLocation } from 'react-router';
import { t } from '@/shared/i18n';
import { buildNavigation } from '@/shared/modules/navigation';
import { useHiddenModules } from '@/shared/modules/hiddenModules';
import { useModules } from '@/shared/modules/ModulesContext';
import { HouseholdSwitcher } from '@/shared/household/HouseholdSwitcher';
import { SessionBanner, SyncAnnouncer, SyncIndicator } from '@/shared/sync/SyncIndicator';
import { BottomNavItem, SideNavItem, moreItem, toItem } from './NavItem';
import { Logo } from './Logo';

/**
 * App-Rahmen:
 * - Handy (< 768 px): Inhalt + untere Leiste (Hauptbereiche + „Mehr“)
 * - Tablet (768–1023 px): schmale Seitenleiste nur mit Symbolen
 * - PC (≥ 1024 px): Seitenleiste mit Symbol und Namen
 */
export function AppShell() {
  const modules = useModules();
  const { hidden } = useHiddenModules();
  const nav = buildNavigation(modules, hidden);
  const sidebarItems = nav.sidebar.map(toItem);
  const { pathname } = useLocation();
  const inMoreSection = nav.more.some((m) => pathname === m.path || pathname.startsWith(`${m.path}/`));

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
          {sidebarItems.map((item) => (
            <div key={item.path}>
              <div className="lg:hidden">
                <SideNavItem item={item} compact />
              </div>
              <div className="hidden lg:block">
                <SideNavItem item={item} compact={false} />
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
          <Suspense fallback={<div className="h-40" aria-busy="true" />}>
            <Outlet />
          </Suspense>
        </div>
      </main>

      <SyncAnnouncer />

      {/* Untere Leiste auf dem Handy */}
      <nav
        aria-label={t('nav.main')}
        className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-card/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md md:hidden"
      >
        <div className="mx-auto flex max-w-lg justify-around px-2 pt-1.5 pb-1.5">
          {nav.bottom.map((m) => (
            <BottomNavItem key={m.id} item={toItem(m)} />
          ))}
          <BottomNavItem item={moreItem} forceActive={inMoreSection} />
        </div>
      </nav>
    </div>
  );
}
