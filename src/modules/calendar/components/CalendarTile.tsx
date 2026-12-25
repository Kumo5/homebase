import { Calendar, Plus } from 'lucide-react';
import { t } from '@/shared/i18n';
import { dayLabel } from '@/shared/lib/days';
import { useToday } from '@/shared/lib/useToday';
import { cn } from '@/shared/lib/utils';
import { useData } from '@/shared/sync/DataProvider';
import { colorClasses } from '@/shared/ui/colors';
import { HomeTile, HomeTileSkeleton, TileAction, TileLink, TileLock, TileText } from '@/shared/ui/home-tile';
import { useCalendar } from '../data/hooks';
import { tileDays } from '../data/occurrences';
import { shortWhen } from './describe';

/** „Heute, 18:00 Uhr“, „Morgen, ganztägig“ */
function when(day: string, item: Parameters<typeof shortWhen>[0], today: string): string {
  const text = shortWhen(item, day, today);
  return `${dayLabel(day, today)}, ${text.charAt(0).toLowerCase()}${text.slice(1)}`;
}

/** Kachel „Kalender“ (Regel in docs/DESIGN.md): Termine von heute und morgen, Tipp öffnet sie. */
export default function CalendarTile() {
  const { canWrite } = useData();
  const data = useCalendar();
  const today = useToday();
  if (!data) return <HomeTileSkeleton />;

  return (
    <HomeTile
      title={t('module.calendar')}
      icon={Calendar}
      accent="calendar"
      to="/kalender"
      label={t('calendar.tile.events')}
      items={tileDays(data.rows, today)}
      itemKey={({ item }) => item.key}
      empty={t('calendar.tile.none')}
      more="/kalender"
      footer={
        canWrite ? (
          <TileAction to="/kalender?neu=termin">
            <Plus aria-hidden className="size-4 text-mod-calendar" />
            {t('calendar.new')}
          </TileAction>
        ) : null
      }
    >
      {({ day, item }) => (
        <TileLink to={`/kalender?termin=${item.event.id}&tag=${item.originalOn}`}>
          <span aria-hidden className={cn('h-8 w-1 shrink-0 rounded-full', colorClasses(item.color).swatch)} />
          <TileText sub={when(day, item, today)}>{item.title}</TileText>
          {item.event.visibility === 'private' ? <TileLock label={t('calendar.private')} /> : null}
        </TileLink>
      )}
    </HomeTile>
  );
}
