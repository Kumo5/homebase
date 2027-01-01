import { lazy, Suspense, useEffect, type ReactNode } from 'react';
import { HashRouter, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router';
import { AuthProvider } from '@/shared/auth/AuthProvider';
import { RequireAuth } from '@/shared/auth/RequireAuth';
import { ModuleErrorBoundary } from '@/shared/errors/ModuleErrorBoundary';
import { readPendingInvite } from '@/shared/household/invitations';
import { LayoutProvider } from '@/shared/modules/LayoutProvider';
import { ModulesProvider, RoleModules } from '@/shared/modules/ModulesContext';
import { SEARCH_PATH } from '@/shared/search/types';
import { IosInstallHint } from '@/shared/pwa/IosInstallHint';
import { PushListener } from '@/shared/push/PushListener';
import { RotateHint } from '@/shared/pwa/RotateHint';
import { hasShared } from '@/shared/pwa/shareTarget';
import { UpdatePrompt } from '@/shared/pwa/UpdatePrompt';
import { DataProvider, useData } from '@/shared/sync/DataProvider';
import { ThemeProvider } from '@/shared/theme/ThemeProvider';
import { Toaster } from '@/shared/ui/toaster';
import { AppShell } from './layout/AppShell';
import { modules, syncTables } from './modules';

const MorePage = lazy(() => import('./pages/MorePage'));
const SearchPage = lazy(() => import('./pages/SearchPage'));
const DayPage = lazy(() => import('./push/DayPage'));
const NotFoundPage = lazy(() => import('./pages/NotFoundPage'));
const AuthPage = lazy(() => import('./auth/AuthPage'));
const ForgotPasswordPage = lazy(() => import('./auth/ForgotPasswordPage'));
const InviteEntryPage = lazy(() => import('./pages/InviteEntryPage'));
const JoinHouseholdPage = lazy(() => import('./pages/JoinHouseholdPage'));

const JOIN_PATH = '/haushalt-beitreten';

/** Kam jemand über einen Einladungs-Link und hat sich erst angemeldet: jetzt weiter zum Beitreten (Phase 7b) */
function PendingInviteRedirect() {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  useEffect(() => {
    if (pathname !== JOIN_PATH && readPendingInvite()) navigate(JOIN_PATH, { replace: true });
  }, [navigate, pathname]);
  return null;
}

/** Aus einer anderen App geteilt (Teilen-Menü am Android): weiter zum Rezept-Import, auch erst nach dem Anmelden */
function SharedRedirect() {
  const navigate = useNavigate();
  useEffect(() => {
    if (hasShared()) navigate('/rezepte?neu=geteilt', { replace: true });
  }, [navigate]);
  return null;
}

function ModulesForRole({ children }: { children: ReactNode }) {
  return <RoleModules guest={!useData().canWrite}>{children}</RoleModules>;
}

/** Bereiche nur für Mitglieder: Ein Gast landet auf der Startseite, auch über eine alte Adresse oder nach einem Rollenwechsel */
function MembersOnly({ children }: { children: ReactNode }) {
  return useData().canWrite ? children : <Navigate to="/" replace />;
}

/** Alles hinter der Anmeldung: lokale Daten + Sync des Kontos, dann der App-Rahmen. */
function ProtectedApp() {
  return (
    <RequireAuth>
      {(user) => (
        <DataProvider key={user.id} userId={user.id} email={user.email} tables={syncTables}>
          <SharedRedirect />
          <PendingInviteRedirect />
          <PushListener />
          <ModulesForRole>
            <LayoutProvider>
              <AppShell />
            </LayoutProvider>
          </ModulesForRole>
        </DataProvider>
      )}
    </RequireAuth>
  );
}

/**
 * Wurzel der App. HashRouter: Adressen wie …/homebase/#/einstellungen funktionieren auf GitHub Pages
 * auch beim Neuladen (siehe docs/ARCHITEKTUR.md, E3).
 *
 * Fehlergrenzen: eine äußere für alles (statt weißer Seite) und je Seite eine eigene. Der `key` sorgt dafür,
 * dass beim Seitenwechsel eine neue Grenze entsteht – ein Fehler in einem Bereich bleibt nicht „hängen“.
 */
export function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <ModulesProvider modules={modules}>
          <HashRouter>
            <ModuleErrorBoundary name="app">
              <Suspense fallback={null}>
                <Routes>
                  <Route path="/anmelden" element={<AuthPage key="login" mode="login" />} />
                  <Route path="/registrieren" element={<AuthPage key="register" mode="register" />} />
                  <Route path="/passwort-vergessen" element={<ForgotPasswordPage />} />
                  <Route path="/einladung" element={<InviteEntryPage />} />
                  <Route element={<ProtectedApp />}>
                    {modules.map((m) => (
                      <Route
                        key={m.id}
                        path={m.path}
                        element={
                          <ModuleErrorBoundary key={m.id} name={m.id}>
                            {m.membersOnly ? (
                              <MembersOnly>
                                <m.page />
                              </MembersOnly>
                            ) : (
                              <m.page />
                            )}
                          </ModuleErrorBoundary>
                        }
                      />
                    ))}
                    <Route
                      path={JOIN_PATH}
                      element={
                        <ModuleErrorBoundary key="join" name="join">
                          <JoinHouseholdPage />
                        </ModuleErrorBoundary>
                      }
                    />
                    <Route
                      path={SEARCH_PATH}
                      element={
                        <ModuleErrorBoundary key="search" name="search">
                          <SearchPage />
                        </ModuleErrorBoundary>
                      }
                    />
                    <Route
                      path="/heute"
                      element={
                        <ModuleErrorBoundary key="day" name="day">
                          <DayPage />
                        </ModuleErrorBoundary>
                      }
                    />
                    <Route path="/mehr" element={<MorePage />} />
                    <Route
                      path="*"
                      element={
                        <ModuleErrorBoundary key="not-found" name="not-found">
                          <NotFoundPage />
                        </ModuleErrorBoundary>
                      }
                    />
                  </Route>
                </Routes>
              </Suspense>
            </ModuleErrorBoundary>
          </HashRouter>
          <Toaster />
          <UpdatePrompt />
          <IosInstallHint />
          <RotateHint />
        </ModulesProvider>
      </AuthProvider>
    </ThemeProvider>
  );
}
