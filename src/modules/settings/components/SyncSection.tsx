import { useLiveQuery } from 'dexie-react-hooks';
import { RefreshCw } from 'lucide-react';
import { t, type TextKey } from '@/shared/i18n';
import { de } from '@/shared/i18n/de';
import { formatDateTime } from '@/shared/i18n/format';
import { useData } from '@/shared/sync/DataProvider';
import { indicatorView } from '@/shared/sync/indicator';
import { usePendingCounts } from '@/shared/sync/pending';
import { useSyncStatusStore } from '@/shared/sync/status';
import { Button } from '@/shared/ui/button';

/** Lesbarer Name einer Tabelle (Text „sync.table.<name>“), sonst der technische Name */
function tableLabel(table: string): string {
  const key = `sync.table.${table}`;
  return key in de ? t(key as TextKey) : table;
}

/** Sync-Details: Zustand, wartende Änderungen, letzte überschriebene Änderungen (Konfliktprotokoll). */
export function SyncSection() {
  const { status, db, syncNow } = useData();
  const state = useSyncStatusStore(status);
  const counts = usePendingCounts(db);
  const pending = counts.rows;
  const conflicts = useLiveQuery(() => db._conflicts.orderBy('at').reverse().limit(20).toArray(), [db], []);
  const view = indicatorView(state.phase, counts.total);
  const Icon = view.icon;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1.5 rounded-xl border border-border bg-card px-4 py-3.5">
        <p className="flex items-center gap-2 font-medium">
          <Icon className="size-5 shrink-0 text-primary" aria-hidden />
          {t(view.label)}
        </p>
        <p className="text-sm text-muted-foreground">
          {state.lastSuccessAt
            ? t('settings.sync.lastSuccess', { time: formatDateTime(new Date(state.lastSuccessAt)) })
            : t('settings.sync.never')}
        </p>
        <p className="text-sm text-muted-foreground">
          {pending === 0
            ? t('settings.sync.none')
            : pending === 1
              ? t('settings.sync.pendingOne')
              : t('settings.sync.pendingMany', { count: pending })}
        </p>
        {counts.files > 0 ? (
          <p className="text-sm text-muted-foreground">
            {counts.files === 1
              ? t('settings.sync.filesOne')
              : t('settings.sync.filesMany', { count: counts.files })}
          </p>
        ) : null}
        {state.lastErrorMessage && state.phase !== 'ok' ? (
          <p className="text-sm text-destructive">{state.lastErrorMessage}</p>
        ) : null}
      </div>

      <div>
        <Button variant="outline" onClick={() => void syncNow()} disabled={state.phase === 'syncing'}>
          <RefreshCw data-icon="inline-start" aria-hidden />
          {t('sync.now')}
        </Button>
      </div>

      <div className="flex flex-col gap-1.5">
        <h3 className="font-semibold">{t('settings.sync.conflicts')}</h3>
        <p className="text-sm text-muted-foreground">{t('settings.sync.conflicts.hint')}</p>
        {conflicts.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('settings.sync.conflicts.empty')}</p>
        ) : (
          <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card text-sm">
            {conflicts.map((c) => (
              <li key={c.id} className="px-4 py-2.5">
                {t('settings.sync.conflicts.item', { table: tableLabel(c.table), time: formatDateTime(new Date(c.at)) })}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
