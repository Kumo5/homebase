import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { notify } from '@/shared/ui/notify';
import { Download } from 'lucide-react';
import { LATER_DAYS, NEVER, nextExportDue } from '@/shared/db/exportReminder';
import { useExportDue } from '@/shared/db/useExportDue';
import { buildExport, downloadFile, exportFileName, hasPrivateRows } from '@/shared/db/exportData';
import { reportError } from '@/shared/errors/errors';
import { t } from '@/shared/i18n';
import { formatNumber } from '@/shared/i18n/format';
import { buildBackup, photosIn, photoSize, type Backup } from '@/shared/import/backup';
import type { ImportRules } from '@/shared/import/types';
import { useImportRules } from '@/shared/import/useImportRules';
import { localToday } from '@/shared/lib/days';
import { useLayout } from '@/shared/modules/LayoutProvider';
import { useData } from '@/shared/sync/DataProvider';
import { Button } from '@/shared/ui/button';
import { Checkbox } from '@/shared/ui/checkbox';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/shared/ui/dialog';
import { Switch } from '@/shared/ui/switch';
import { amount } from './importText';
import { SettingsSheetRow } from './SettingsGroup';

/** „Daten exportieren“: Sicherung des aktiven Haushalts als Datei, direkt aus der lokalen Datenbank */
export function ExportSection() {
  const due = useExportDue();
  return (
    <SettingsSheetRow name="export" icon={Download} title={t('settings.export')} text={t(due ? 'settings.export.due' : 'settings.export.short')} due={due} hint={t('settings.export.hint')}>
      <ExportForm due={due} />
    </SettingsSheetRow>
  );
}

type Problem = Exclude<Backup, { kind: 'ready' }>;
type Choice = { photos?: boolean; skipMissing?: boolean; ignoreLimit?: boolean };

function ExportForm({ due }: { due: boolean }) {
  const { db, tables, householdId, userId, files } = useData();
  const { layout, change } = useLayout();
  const reminds = layout.exportDue !== NEVER;
  const loadRules = useImportRules();
  const [rules, setRules] = useState<ImportRules | null>(null);
  const [busy, setBusy] = useState(false);
  const [includePrivate, setIncludePrivate] = useState(false);
  const [wantsPhotos, setWantsPhotos] = useState(true);
  const [problem, setProblem] = useState<Problem | null>(null);
  const hasPrivate = useLiveQuery(() => hasPrivateRows(db, tables, householdId), [db, tables, householdId]);
  const withPrivate = includePrivate && Boolean(hasPrivate);

  useEffect(() => {
    loadRules().then(setRules, (error: unknown) => reportError(error, 'Export'));
  }, [loadRules]);

  const photos = useLiveQuery(async () => {
    if (!rules) return undefined;
    const paths = photosIn(await buildExport(db, tables, householdId, userId, new Date(), { includePrivate: withPrivate }), rules);
    return { count: paths.length, size: await photoSize(db, paths) };
  }, [db, tables, householdId, userId, rules, withPrivate]);

  async function save(choice: Choice = {}) {
    setProblem(null);
    setBusy(true);
    try {
      const now = new Date();
      const file = await buildExport(db, tables, householdId, userId, now, { includePrivate: withPrivate });
      const paths = (choice.photos ?? wantsPhotos) ? photosIn(file, rules ?? (await loadRules())) : [];
      const backup = await buildBackup(db, files, file, exportFileName(now), paths, choice);
      if (backup.kind !== 'ready') return setProblem(backup);
      const name = exportFileName(now, paths.length ? 'zip' : 'json');
      downloadFile(name, backup.blob);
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
    <div className="flex flex-col items-start gap-2">
      {photos?.count ? (
        <label className="flex min-h-11 cursor-pointer items-center gap-3">
          <Checkbox checked={wantsPhotos} onCheckedChange={(v) => setWantsPhotos(v === true)} />
          <span>
            {t('settings.export.photos')}
            <span className="block text-sm text-muted-foreground">{photoText(photos.count, photos.size)}</span>
          </span>
        </label>
      ) : null}
      {hasPrivate ? (
        <label className="flex min-h-11 cursor-pointer items-center gap-3">
          <Checkbox checked={includePrivate} onCheckedChange={(v) => setIncludePrivate(v === true)} />
          <span>
            {t('settings.export.private')}
            {wantsPhotos ? <span className="block text-sm text-muted-foreground">{t('settings.export.privatePhotos')}</span> : null}
          </span>
        </label>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" disabled={busy} onClick={() => void save()}>
          <Download />
          {t(busy ? 'settings.export.working' : 'settings.export.button')}
        </Button>
        {due ? (
          <Button variant="ghost" onClick={() => change(() => ({ exportDue: nextExportDue(localToday(), LATER_DAYS) }))}>
            {t('settings.export.later')}
          </Button>
        ) : null}
      </div>
      <p className="text-sm text-muted-foreground">{t('settings.export.open')}</p>
      <label className="mt-2 flex min-h-11 w-full cursor-pointer items-center gap-3 border-t border-border pt-3">
        <span className="flex-1">{t('export.reminder.switch')}</span>
        <Switch checked={reminds} onCheckedChange={(on) => change(() => ({ exportDue: on ? nextExportDue(localToday()) : NEVER }))} />
      </label>
      <ProblemDialog problem={problem} onClose={() => setProblem(null)} onSave={(choice) => void save(choice)} />
    </div>
  );
}

/** „38 Fotos, etwa 2 MB“ */
function photoText(count: number, size: number | null): string {
  const photos = amount(count, 'import.photo', 'import.photos');
  if (size === null) return photos;
  const megabytes = size / 1024 / 1024;
  return megabytes < 1 ? t('settings.export.photosSmall', { photos }) : t('settings.export.photosSize', { photos, size: formatNumber(Math.round(megabytes)) });
}

/** Nie eine unvollständige Sicherung, ohne dass man es weiß */
function ProblemDialog({ problem, onClose, onSave }: { problem: Problem | null; onClose: () => void; onSave: (choice: Choice) => void }) {
  if (!problem) return null;
  const count = problem.kind === 'missing' ? problem.count : 0;
  const one = count === 1;
  const [title, text] = {
    missing: [one ? t('settings.export.missingOne') : t('settings.export.missing', { count }), t('settings.export.missing.text')],
    photosTooBig: [t('settings.export.tooBig'), t('settings.export.tooBig.photos')],
    rowsTooMany: [t('settings.export.tooBig'), t('settings.export.tooBig.rows')],
  }[problem.kind] as [string, string];
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{text}</DialogDescription>
        </DialogHeader>
        <DialogFooter className="sm:flex-col">
          {problem.kind === 'missing' ? (
            <>
              <Button onClick={() => onSave({})}>{t('settings.export.retry')}</Button>
              <Button variant="outline" onClick={() => onSave({ skipMissing: true })}>
                {one ? t('settings.export.skipOne') : t('settings.export.skip', { count })}
              </Button>
            </>
          ) : problem.kind === 'photosTooBig' ? (
            <Button onClick={() => onSave({ photos: false })}>{t('settings.export.withoutPhotos')}</Button>
          ) : (
            <Button onClick={() => onSave({ photos: false, ignoreLimit: true })}>{t('settings.export.anyway')}</Button>
          )}
          <DialogClose asChild>
            <Button variant="ghost">{t('common.cancel')}</Button>
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
