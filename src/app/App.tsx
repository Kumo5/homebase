import { lazy, Suspense } from 'react';
import { HashRouter, Route, Routes } from 'react-router';
import { ModuleErrorBoundary } from '@/shared/errors/ModuleErrorBoundary';
import { ModulesProvider } from '@/shared/modules/ModulesContext';
import { IosInstallHint } from '@/shared/pwa/IosInstallHint';
import { UpdatePrompt } from '@/shared/pwa/UpdatePrompt';
import { ThemeProvider } from '@/shared/theme/ThemeProvider';
import { Toaster } from '@/shared/ui/toaster';
import { AppShell } from './layout/AppShell';
import { modules } from './modules';

const MorePage = lazy(() => import('./pages/MorePage'));
const NotFoundPage = lazy(() => import('./pages/NotFoundPage'));
const AuthPage = lazy(() => import('./auth/AuthPage'));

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
      <ModulesProvider modules={modules}>
        <HashRouter>
          <ModuleErrorBoundary name="app">
            <Suspense fallback={null}>
              <Routes>
                <Route path="/anmelden" element={<AuthPage key="login" mode="login" />} />
                <Route path="/registrieren" element={<AuthPage key="register" mode="register" />} />
                <Route element={<AppShell />}>
                  {modules.map((m) => (
                    <Route
                      key={m.id}
                      path={m.path}
                      element={
                        <ModuleErrorBoundary key={m.id} name={m.id}>
                          <m.page />
                        </ModuleErrorBoundary>
                      }
                    />
                  ))}
                  <Route
                    path="/mehr"
                    element={
                      <ModuleErrorBoundary key="more" name="more">
                        <MorePage />
                      </ModuleErrorBoundary>
                    }
                  />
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
      </ModulesProvider>
    </ThemeProvider>
  );
}
