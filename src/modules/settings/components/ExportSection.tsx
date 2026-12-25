import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { notify } from '@/shared/ui/notify';
import { Download } from 'lucide-react';
import { LATER_DAYS, NEVER, nextExportDue } from '@/shared/db/exportReminder';
import { useExportDue } from '@/shared/db/useExportDue';
import { buildExport, downloadJson, exportFileName, hasPrivateRows } from '@/shared/db/exportData';
import { reportError } from '@/shared/errors/errors';
import { t } from '@/shared/i18n';
import { localToday } from '@/shared/lib/days';
import { useLayout } from '@/shared/modules/LayoutProvider';
import { useData } from '@/shared/sync/DataProvider';
import { Button } from '@/shared/ui/button';
import { Checkbox } from '@/shared/ui/checkbox';
import { Switch } from '@/shared/ui/switch';
import { SettingsSheetRow } from './SettingsGroup';

/** „Daten exportieren“: JSON-Datei mit den Daten des aktiven Haushalts, direkt aus der lokalen Datenbank */
export function ExportSection() {
  const { db, tables, householdId, userId } = useData();
  const { layout, change } = useLayout();
  const reminds = layout.exportDue !== NEVER;
  const due = useExportDue();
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
      if (reminds) change(() => ({ exportDue: nextExportDue(localToday(now)) }));
      notify.info(t('settings.export.done', { file: name }));
    } catch (error) {
      reportError(error, 'Export');
      notify.error(t('settings.export.failed'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <SettingsSheetRow name="export" icon={Download} title={t('settings.export')} text={t(due ? 'settings.export.due' : 'settings.export.short')} due={due} hint={t('settings.export.hint')}>
      <div className="flex flex-col items-start gap-2">
        {hasPrivate ? (
          <label className="flex min-h-11 cursor-pointer items-center gap-3">
            <Checkbox checked={includePrivate} onCheckedChange={(v) => setIncludePrivate(v === true)} />
            <span>{t('settings.export.private')}</span>
          </label>
        ) : null}
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" disabled={busy} onClick={() => void handleExport()}>
            <Download />
            {t('settings.export.button')}
          </Button>
          {due ? (
            <Button variant="ghost" onClick={() => change(() => ({ exportDue: nextExportDue(localToday(), LATER_DAYS) }))}>
              {t('settings.export.later')}
            </Button>
          ) : null}
        </div>
        <label className="mt-2 flex min-h-11 w-full cursor-pointer items-center gap-3 border-t border-border pt-3">
          <span className="flex-1">{t('export.reminder.switch')}</span>
          <Switch checked={reminds} onCheckedChange={(on) => change(() => ({ exportDue: on ? nextExportDue(localToday()) : NEVER }))} />
        </label>
      </div>
    </SettingsSheetRow>
  );
}
