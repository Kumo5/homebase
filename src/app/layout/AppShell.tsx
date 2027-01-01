import { Suspense, useMemo, useRef } from 'react';
import { Outlet, useLocation } from 'react-router';
import { t } from '@/shared/i18n';
import { useTrackHome } from '@/shared/lib/homeEntry';
import { useHistoryOverlay } from '@/shared/lib/useHistoryOverlay';
import { useFadeOnChange } from '@/shared/lib/motion';
import { cn } from '@/shared/lib/utils';
import { useIsApp } from '@/shared/lib/useMediaQuery';
import { useLayout } from '@/shared/modules/LayoutProvider';
import { buildNavigation } from '@/shared/modules/navigation';
import { useHiddenModules } from '@/shared/modules/hiddenModules';
import { useModules } from '@/shared/modules/ModulesContext';
import { HouseholdGate } from '@/shared/push/HouseholdGate';
import { SessionBanner, SyncAnnouncer, SyncIndicator, useCloudNeeded } from '@/shared/sync/SyncIndicator';
import { HomeButton } from '@/shared/ui/home-button';
import { AreasSheet } from './AreasSheet';
import { SideBar } from './SideBar';
import { useSearchKey } from './useSearchKey';

/**
 * App-Rahmen:
 * - Handy und iPad (auch schmale Fenster am PC): keine Leiste. Alle Bereiche stehen auf der Startseite, überall sonst führt das Haus-Symbol oben
 *   links dorthin zurück
 * - PC: Seitenleiste mit Symbol und Namen, unter 1024 px nur mit Symbolen
 */
export function AppShell() {
  const modules = useModules();
  const { hidden } = useHiddenModules();
  const { layout } = useLayout();
  const nav = useMemo(() => buildNavigation(modules, hidden, layout), [modules, hidden, layout]);
  const { pathname, state } = useLocation();
  useSearchKey();

  const contentRef = useFadeOnChange<HTMLDivElement>(pathname);
  const isApp = useIsApp();
  useTrackHome(isApp);
  const cloud = useCloudNeeded() && isApp;
  // „Alle“ beendet das Bearbeiten der Startseite, sonst führte „Fertig“ in der Leiste dorthin zurück
  const overlay = useHistoryOverlay('areas', 'home-edit');
  const sheetOpen = overlay.open && !isApp;
  const sideRef = useRef<HTMLElement>(null);
  const sideOverlay = (state as { overlay?: string } | null)?.overlay;
  const sideEditing = !isApp && (sideOverlay === 'side-edit' || sideOverlay === 'side-add');

  return (
    <div className="min-h-dvh pc:flex">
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
        className="group/main min-w-0 flex-1 overflow-x-clip px-4 pt-[calc(env(safe-area-inset-top)+var(--page-pad))] pb-[calc(env(safe-area-inset-bottom)+48px)] outline-none app:min-h-dvh sm:px-6 pc:px-8 pc:pt-10 pc:pb-12 pc-wide:px-12"
      >
        {/* Am iPad sind die Bereiche einspaltig: Breiter wären Zeilen und Texte schlecht zu lesen. Die Startseite nutzt den ganzen Platz. */}
        <div className={cn('mx-auto w-full', !isApp ? 'max-w-5xl' : pathname === '/' ? 'max-w-6xl' : 'max-w-4xl')}>
          <SessionBanner />
          <div data-cloud={cloud ? '' : undefined} className="relative">
            {pathname === '/' ? null : <HomeButton className="absolute top-0 -left-2 z-5 group-has-data-own-home/main:hidden" />}
            {/* Handy und iPad: nur, wenn etwas nicht stimmt; über festen Kopfzeilen der Seiten (z. B. Einkaufsmodus) */}
            {cloud ? <SyncIndicator className="absolute top-0 -right-2 z-20" /> : null}
            <div ref={contentRef}>
              <Suspense fallback={<div className="h-40" aria-busy="true" />}>
                <HouseholdGate>
                  <Outlet />
                </HouseholdGate>
              </Suspense>
            </div>
          </div>
        </div>
      </main>

      <SyncAnnouncer />

      <AreasSheet open={sheetOpen} onClose={overlay.hide} areas={nav.areas} barRef={sideRef} />
    </div>
  );
}
