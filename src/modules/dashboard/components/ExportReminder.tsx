import { useLiveQuery } from 'dexie-react-hooks';
import { Download } from 'lucide-react';
import { Link } from 'react-router';
import { isExportDue, LATER_DAYS, nextExportDue } from '@/shared/db/exportReminder';
import { t } from '@/shared/i18n';
import { localToday } from '@/shared/lib/days';
import { useLayout } from '@/shared/modules/LayoutProvider';
import { useData } from '@/shared/sync/DataProvider';
import { Button } from '@/shared/ui/button';

/** Einmal im Monat: Hinweis auf den Export. „Später“ fragt in einer Woche wieder, abschalten geht beim Export. */
export function ExportReminder({ now }: { now: Date }) {
  const { db, userId } = useData();
  const { layout, change } = useLayout();
  const createdAt = useLiveQuery(async () => (await db.rows('profiles').get(userId))?.created_at, [db, userId]);
  const today = localToday(now);
  if (!isExportDue(layout, createdAt, today)) return null;
  return (
    <section aria-label={t('export.reminder.title')} className="mb-5 flex flex-wrap items-center gap-x-4 gap-y-1 rounded-xl border border-border bg-card px-4 py-3">
      <Download aria-hidden className="size-5 shrink-0 text-muted-foreground" />
      <div className="min-w-48 flex-1">
        <h2 className="font-medium">{t('export.reminder.title')}</h2>
        <p className="text-sm text-muted-foreground">{t('export.reminder.text')}</p>
      </div>
      <div className="ml-auto flex gap-2">
        <Button variant="ghost" onClick={() => change(() => ({ exportDue: nextExportDue(today, LATER_DAYS) }))}>
          {t('export.reminder.later')}
        </Button>
        <Button asChild variant="outline">
          <Link to="/einstellungen" state={{ overlay: 'settings-export' }}>
            {t('export.reminder.open')}
          </Link>
        </Button>
      </div>
    </section>
  );
}
