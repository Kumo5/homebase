import type { ReactNode } from 'react';
import { Navigate } from 'react-router';
import { t } from '@/shared/i18n';
import { LoadingScreen } from '@/shared/ui/loading-screen';
import { useAuth, type AuthUser } from './AuthProvider';

/** Seitenschutz: Die ganze App gibt es nur mit Anmeldung (Entscheidung Phase 1b). */
export function RequireAuth({ children }: { children: (user: AuthUser) => ReactNode }) {
  const { status, user } = useAuth();
  if (status === 'loading') return <LoadingScreen label={t('auth.loading')} />;
  if (status !== 'signedIn' || !user) return <Navigate to="/anmelden" replace />;
  return <>{children(user)}</>;
}
