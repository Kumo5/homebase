import { Suspense, useMemo, useRef } from 'react';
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
import { SessionBanner, SyncAnnouncer, SyncIndicator } from '@/shared/sync/SyncIndicator';
import { AreasSheet } from './AreasSheet';
import { BottomNavItem, isInside, toItem } from './NavItem';
import { SideBar } from './SideBar';
import { useSearchKey } from './useSearchKey';

/**
 * App-Rahmen:
 * - Handy (< 768 px): Inhalt + untere Leiste („Start“ und bis zu vier selbst gewählte Bereiche; alle Bereiche stehen als Symbole auf der Startseite)
 * - Tablet (768–1023 px): schmale Seitenleiste nur mit Symbolen
 * - PC (≥ 1024 px): Seitenleiste mit Symbol und Namen
 */
export function AppShell() {
  const modules = useModules();
  const { hidden } = useHiddenModules();
  const { layout } = useLayout();
  const nav = useMemo(() => buildNavigation(modules, hidden, layout), [modules, hidden, layout]);
  const { pathname, state } = useLocation();
  // Handy: Was nicht in der Leiste steht (auch Einstellungen und Suche), öffnet man über die Startseite, also leuchtet dort „Start“
  const atHome = !nav.bar.some((m) => isInside(pathname, m.path));
  useSearchKey();
  const activeFor = (id: string) => (id === nav.start?.id ? atHome : undefined);

  const contentRef = useFadeOnChange<HTMLDivElement>(pathname);
  const isPhone = useIsPhone();
  // „Alle“ beendet das Bearbeiten der Startseite, sonst führte „Fertig“ in der Leiste dorthin zurück
  const overlay = useHistoryOverlay('areas', 'home-edit');
  const sheetOpen = overlay.open;
  const sheet = sheetOpen ? { close: overlay.hide } : undefined;
  const barRef = useRef<HTMLElement>(null);
  const sideRef = useRef<HTMLElement>(null);
  const sideOverlay = (state as { overlay?: string } | null)?.overlay;
  const sideEditing = !isPhone && (sideOverlay === 'side-edit' || sideOverlay === 'side-add');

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

      <SideBar nav={nav} sheetOpen={sheetOpen} onAll={overlay} asideRef={sideRef} />

      <main
        id="main"
        tabIndex={-1}
        inert={sideEditing}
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
        </div>
      </nav>
      <AreasSheet
        phone={isPhone}
        open={sheetOpen}
        onClose={overlay.hide}
        areas={nav.areas}
        bar={nav.bar}
        barRef={isPhone ? barRef : sideRef}
      />
    </div>
  );
}
