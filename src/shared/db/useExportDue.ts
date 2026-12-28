import { useLiveQuery } from 'dexie-react-hooks';
import { useToday } from '@/shared/lib/useToday';
import { useLayout } from '@/shared/modules/LayoutProvider';
import { useData } from '@/shared/sync/DataProvider';
import { isExportDue } from './exportReminder';

/** Ist der monatliche Export wieder dran? PC: Hinweis auf der Startseite, überall: Punkt in den Einstellungen, auf Handy und iPad am Zahnrad */
export function useExportDue(): boolean {
  const { db, userId } = useData();
  const { layout } = useLayout();
  const today = useToday();
  const createdAt = useLiveQuery(async () => (await db.rows('profiles').get(userId))?.created_at, [db, userId]);
  return isExportDue(layout, createdAt, today);
}
