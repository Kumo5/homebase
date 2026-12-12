import { useLiveQuery } from 'dexie-react-hooks';
import { refreshSession } from '@/shared/auth/auth';
import { t } from '@/shared/i18n';
import { cn } from '@/shared/lib/utils';
import { useData } from './DataProvider';
import { indicatorView } from './indicator';
import { useSyncStatusStore } from './status';

const toneClass = {
  muted: 'text-muted-foreground',
  primary: 'text-primary',
  warning: 'text-foreground',
  danger: 'text-destructive',
} as const;

/**
 * Sync-Symbol: zeigt den Zustand, ein Klick gleicht sofort ab.
 * Bei „Sitzung abgelaufen“ erneuert ein Klick zuerst die Anmeldung (ist sie endgültig ungültig,
 * führt die App von selbst zur Anmeldeseite).
 * `withLabel`: Text daneben (Seitenleiste am PC), sonst nur das Symbol (Text für Screenreader).
 */
export function SyncIndicator({ withLabel = false, className }: { withLabel?: boolean; className?: string }) {
  const { status, db, syncNow } = useData();
  const { phase } = useSyncStatusStore(status);
  const pending = useLiveQuery(() => db._outbox.count(), [db], 0);
  const view = indicatorView(phase, pending);
  const label = t(view.label);
  const Icon = view.icon;

  async function onClick() {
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
  const pending = useLiveQuery(() => db._outbox.count(), [db], 0);
  return (
    <span aria-live="polite" className="sr-only">
      {ANNOUNCED.has(phase) ? t(indicatorView(phase, pending).label) : ''}
    </span>
  );
}
