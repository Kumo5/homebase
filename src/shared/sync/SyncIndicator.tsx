import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useNavigate } from 'react-router';
import { refreshSession } from '@/shared/auth/auth';
import { useAuth } from '@/shared/auth/AuthProvider';
import { t } from '@/shared/i18n';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import { useData } from './DataProvider';
import { CLOUD_SOON_MS, cloudNeed, indicatorView } from './indicator';
import { usePendingCounts } from './pending';
import { useSyncStatusStore } from './status';

const toneClass = {
  muted: 'text-muted-foreground',
  primary: 'text-primary',
  warning: 'text-foreground',
  danger: 'text-destructive',
} as const;

/**
 * Sync-Symbol: zeigt den Zustand, ein Klick gleicht sofort ab.
 * Bei „Sitzung abgelaufen“ erneuert ein Klick zuerst die Anmeldung. Ist sie endgültig ungültig, führt er zur
 * Anmeldeseite.
 * `withLabel`: Text daneben (Seitenleiste am PC), sonst nur das Symbol (Text für Screenreader).
 */
export function SyncIndicator({ withLabel = false, className }: { withLabel?: boolean; className?: string }) {
  const { status, db, syncNow } = useData();
  const { expired } = useAuth();
  const navigate = useNavigate();
  const { phase } = useSyncStatusStore(status);
  const pending = usePendingCounts(db).total;
  const view = indicatorView(phase, pending);
  const label = t(view.label);
  const Icon = view.icon;

  async function onClick() {
    if (expired && navigator.onLine) return navigate('/anmelden');
    if (phase === 'auth') await refreshSession();
    await syncNow();
  }

  return (
    <button
      type="button"
      onClick={() => void onClick()}
      title={`${label} – ${t('sync.now')}`}
      aria-label={`${label} ${t('sync.now')}`}
      className={cn(
        'flex min-h-11 min-w-11 items-center gap-3 rounded-lg px-2.5 text-left text-sm transition-colors hover:bg-accent',
        withLabel ? 'justify-start' : 'justify-center',
        className,
      )}
    >
      <Icon
        className={cn('size-5 shrink-0', toneClass[view.tone], view.spinning && 'animate-pulse motion-reduce:animate-none')}
        aria-hidden
      />
      {withLabel ? <span className="min-w-0 text-muted-foreground">{label}</span> : null}
    </button>
  );
}

/** Muss das Sync-Symbol am Handy gerade zu sehen sein? */
export function useCloudNeeded(): boolean {
  const { status, db } = useData();
  const { phase } = useSyncStatusStore(status);
  const need = cloudNeed(phase, usePendingCounts(db).total);
  const [shown, setShown] = useState(false);
  const timer = useRef(0);
  useEffect(() => {
    if (need === 'keep' || (need === 'soon' && timer.current)) return;
    window.clearTimeout(timer.current);
    timer.current = need === 'soon' ? window.setTimeout(() => setShown(true), CLOUD_SOON_MS) : 0;
    if (need !== 'soon') setShown(need === 'now');
  }, [need]);
  useEffect(
    () => () => {
      window.clearTimeout(timer.current);
      timer.current = 0;
    },
    [],
  );
  return shown;
}

/** Zustände, die Screenreader-Nutzer erfahren müssen. „Alles übertragen“ nach jedem automatischen Lauf
 *  wäre störend, deshalb wird nur angesagt, wenn etwas nicht stimmt. */
const ANNOUNCED: ReadonlySet<string> = new Set(['offline', 'auth', 'error']);

/**
 * Ansage für Screenreader bei Problemen mit dem Sync. Genau EINMAL im App-Rahmen einbauen
 * (nicht im Knopf, sonst wird doppelt vorgelesen).
 */
export function SyncAnnouncer() {
  const { status, db } = useData();
  const { phase } = useSyncStatusStore(status);
  const pending = usePendingCounts(db).total;
  return (
    <span aria-live="polite" className="sr-only">
      {ANNOUNCED.has(phase) ? t(indicatorView(phase, pending).label) : ''}
    </span>
  );
}

function subscribeOnline(listener: () => void): () => void {
  window.addEventListener('online', listener);
  window.addEventListener('offline', listener);
  return () => {
    window.removeEventListener('online', listener);
    window.removeEventListener('offline', listener);
  };
}

/**
 * Bitte um eine neue Anmeldung, wenn die Sitzung ungültig ist. Nur mit Internet, vorher ginge es ohnehin nicht.
 * Alles andere bleibt benutzbar. Nach der Anmeldung (auch in einem anderen Tab) wird sofort abgeglichen.
 */
export function SessionBanner() {
  const { expired } = useAuth();
  const { syncNow } = useData();
  const online = useSyncExternalStore(subscribeOnline, () => navigator.onLine);
  const navigate = useNavigate();
  const wasExpired = useRef(false);
  useEffect(() => {
    if (wasExpired.current && !expired) void syncNow();
    wasExpired.current = Boolean(expired);
  }, [expired, syncNow]);

  if (!expired || !online) return null;
  return (
    <div role="status" className="mb-6 flex flex-col items-start gap-3 rounded-xl border border-border bg-card px-4 py-3 max-md:mt-2">
      <p className="text-[15px]">{t('session.expired')}</p>
      <Button onClick={() => navigate('/anmelden')}>{t('session.signIn')}</Button>
    </div>
  );
}
