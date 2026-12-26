import type { LucideIcon } from 'lucide-react';
import {
  CloudCheck,
  CloudExclamationPoint,
  CloudOff,
  CloudSync,
  CloudUpload,
  KeyRound,
  TriangleExclamationPoint,
} from 'lucide-react';
import type { TextKey } from '@/shared/i18n';
import type { SyncPhase } from './status';

export type IndicatorView = {
  icon: LucideIcon;
  label: TextKey;
  tone: 'muted' | 'primary' | 'warning' | 'danger';
  spinning?: boolean;
};

/** Was das Sync-Symbol zeigt: aus Zustand und Anzahl wartender Änderungen. */
export function indicatorView(phase: SyncPhase, pending: number): IndicatorView {
  switch (phase) {
    case 'syncing':
      return { icon: CloudSync, label: 'sync.status.syncing', tone: 'primary', spinning: true };
    case 'offline':
      return { icon: CloudOff, label: 'sync.status.offline', tone: 'muted' };
    case 'auth':
      return { icon: KeyRound, label: 'sync.status.auth', tone: 'warning' };
    case 'error':
      return { icon: TriangleExclamationPoint, label: 'sync.status.error', tone: 'danger' };
    case 'waiting':
      return { icon: CloudExclamationPoint, label: 'sync.status.waiting', tone: 'warning' };
    default:
      if (pending > 0) return { icon: CloudUpload, label: 'sync.status.pending', tone: 'muted' };
      return phase === 'idle'
        ? { icon: CloudSync, label: 'sync.status.idle', tone: 'muted' }
        : { icon: CloudCheck, label: 'sync.status.ok', tone: 'primary' };
  }
}

/**
 * Am Handy steht das Symbol nur, wenn es etwas zu sagen gibt (docs/DESIGN.md §4): offline, abgemeldet oder Fehler sofort; noch nicht
 * Übertragenes und still wiederholte Versuche erst nach einer Weile, sonst blinkte es bei jedem Häkchen. Während eines Abgleichs bleibt es, wie es war.
 */
export type CloudNeed = 'now' | 'soon' | 'keep' | 'no';
export const CLOUD_SOON_MS = 5000;

export function cloudNeed(phase: SyncPhase, pending: number): CloudNeed {
  if (phase === 'offline' || phase === 'auth' || phase === 'error') return 'now';
  if (phase === 'syncing') return 'keep';
  return phase === 'waiting' || pending > 0 ? 'soon' : 'no';
}
