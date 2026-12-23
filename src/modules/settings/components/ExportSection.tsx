import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { notify } from '@/shared/ui/notify';
import { Download } from 'lucide-react';
import { buildExport, downloadJson, exportFileName, hasPrivateRows } from '@/shared/db/exportData';
import { reportError } from '@/shared/errors/errors';
import { t } from '@/shared/i18n';
import { useData } from '@/shared/sync/DataProvider';
import { Button } from '@/shared/ui/button';
import { Checkbox } from '@/shared/ui/checkbox';
import { SettingsSheetRow } from './SettingsGroup';

/** „Daten exportieren“: JSON-Datei mit den Daten des aktiven Haushalts, direkt aus der lokalen Datenbank */
export function ExportSection() {
  const { db, tables, householdId, userId } = useData();
  const [busy, setBusy] = useState(false);
  const [includePrivate, setIncludePrivate] = useState(false);
  const hasPrivate = useLiveQuery(() => hasPrivateRows(db, tables, householdId), [db, tables, householdId]);

  async function handleExport() {
    setBusy(true);
    try {
      const now = new Date();
      const file = await buildExport(db, tables, householdId, userId, now, { includePrivate: includePrivate && Boolean(hasPrivate) });
      const name = exportFileName(now);
      downloadJson(name, file);
      notify.info(t('settings.export.done', { file: name }));
    } catch (error) {
      reportError(error, 'Export');
      notify.error(t('settings.export.failed'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <SettingsSheetRow name="export" icon={Download} title={t('settings.export')} text={t('settings.export.short')} hint={t('settings.export.hint')}>
      <div className="flex flex-col items-start gap-2">
        {hasPrivate ? (
          <label className="flex min-h-11 cursor-pointer items-center gap-3">
            <Checkbox checked={includePrivate} onCheckedChange={(v) => setIncludePrivate(v === true)} />
            <span>{t('settings.export.private')}</span>
          </label>
        ) : null}
        <Button variant="outline" disabled={busy} onClick={() => void handleExport()}>
          <Download />
          {t('settings.export.button')}
        </Button>
      </div>
    </SettingsSheetRow>
  );
}
