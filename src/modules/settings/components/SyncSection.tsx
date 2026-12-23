import { useLiveQuery } from 'dexie-react-hooks';
import { History } from 'lucide-react';
import { t, type TextKey } from '@/shared/i18n';
import { de } from '@/shared/i18n/de';
import { formatDateTime } from '@/shared/i18n/format';
import { useData } from '@/shared/sync/DataProvider';
import { indicatorView } from '@/shared/sync/indicator';
import { usePendingCounts } from '@/shared/sync/pending';
import { useSyncStatusStore } from '@/shared/sync/status';
import { Button } from '@/shared/ui/button';
import { SettingsRow, SettingsSheetRow } from './SettingsGroup';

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

  return (
    <>
      <SettingsRow
        icon={view.icon}
        title={t(view.label)}
        text={
          <>
            <span className="block">
              {state.lastSuccessAt ? t('settings.sync.lastSuccess', { time: formatDateTime(new Date(state.lastSuccessAt)) }) : t('settings.sync.never')}
            </span>
            {pending ? <span className="block">{pending === 1 ? t('settings.sync.pendingOne') : t('settings.sync.pendingMany', { count: pending })}</span> : null}
            {counts.files ? (
              <span className="block">{counts.files === 1 ? t('settings.sync.filesOne') : t('settings.sync.filesMany', { count: counts.files })}</span>
            ) : null}
            {state.lastErrorMessage && state.phase !== 'ok' ? <span className="block text-destructive">{state.lastErrorMessage}</span> : null}
          </>
        }
        end={
          <Button variant="outline" aria-label={t('sync.now')} onClick={() => void syncNow()} disabled={state.phase === 'syncing'}>
            {t('settings.sync.short')}
          </Button>
        }
      />
      <SettingsSheetRow
        name="conflicts"
        icon={History}
        title={t('settings.sync.conflicts')}
        text={conflicts.length ? t('settings.sync.conflicts.count', { count: conflicts.length }) : t('settings.sync.conflicts.empty')}
        hint={t('settings.sync.conflicts.hint')}
      >
        {conflicts.length === 0 ? (
          <p className="text-muted-foreground">{t('settings.sync.conflicts.empty')}</p>
        ) : (
          <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card text-sm">
            {conflicts.map((c) => (
              <li key={c.id} className="px-4 py-2.5">
                {t('settings.sync.conflicts.item', { table: tableLabel(c.table), time: formatDateTime(new Date(c.at)) })}
              </li>
            ))}
          </ul>
        )}
      </SettingsSheetRow>
    </>
  );
}
