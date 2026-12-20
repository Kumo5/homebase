import { useState } from 'react';
import { notify } from '@/shared/ui/notify';
import { Download } from 'lucide-react';
import { buildExport, downloadJson, exportFileName } from '@/shared/db/exportData';
import { reportError } from '@/shared/errors/errors';
import { t } from '@/shared/i18n';
import { useData } from '@/shared/sync/DataProvider';
import { Button } from '@/shared/ui/button';

/** „Daten exportieren“: JSON-Datei mit den Daten des aktiven Haushalts, direkt aus der lokalen Datenbank */
export function ExportSection() {
  const { db, tables, householdId, userId } = useData();
  const [busy, setBusy] = useState(false);

  async function handleExport() {
    setBusy(true);
    try {
      const now = new Date();
      const file = await buildExport(db, tables, householdId, userId, now);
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
    <div>
      <Button variant="outline" disabled={busy} onClick={() => void handleExport()}>
        <Download />
        {t('settings.export.button')}
      </Button>
    </div>
  );
}
