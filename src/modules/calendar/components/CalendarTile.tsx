import { useId } from 'react';
import { Link } from 'react-router';
import { Calendar, ChevronRight, Lock, Plus } from 'lucide-react';
import { t } from '@/shared/i18n';
import { dayLabel } from '@/shared/lib/days';
import { useToday } from '@/shared/lib/useToday';
import { cn } from '@/shared/lib/utils';
import { useData } from '@/shared/sync/DataProvider';
import { colorClasses } from '@/shared/ui/colors';
import { ModuleIcon } from '@/shared/ui/module-icon';
import { useCalendar } from '../data/hooks';
import { tileDays } from '../data/occurrences';
import { shortWhen } from './describe';

const rowLink =
  'flex min-h-11 items-center gap-3 rounded-lg px-3 transition-colors hover:bg-muted/60 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none';

/** Kachel „Kalender“ (Regel in docs/DESIGN.md): Termine von heute und morgen, höchstens fünf, Tipp öffnet sie. */
export default function CalendarTile() {
  const { canWrite } = useData();
  const data = useCalendar();
  const today = useToday();
  const titleId = useId();
  if (!data) return <div className="h-32 rounded-2xl border border-border bg-card" aria-hidden />;
  const { days, more } = tileDays(data.rows, today);

  return (
    <section aria-labelledby={titleId} className="flex flex-col gap-1 rounded-2xl border border-border bg-card p-2">
      <Link to="/kalender" className={cn(rowLink, 'group min-h-12 py-1')}>
        <ModuleIcon icon={Calendar} accent="calendar" size="sm" />
        <span id={titleId} className="flex-1 font-semibold">
          {t('module.calendar')}
        </span>
        <ChevronRight aria-hidden className="size-5 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
      </Link>

      {days.length ? (
        <div className="flex flex-col gap-1 border-t border-border pt-2">
          {days.map(({ day, items }) => (
            <section key={day} aria-label={dayLabel(day, today)}>
              <h3 className="px-3 text-sm font-semibold text-muted-foreground">{dayLabel(day, today)}</h3>
              <ul className="flex flex-col">
                {items.map((item) => (
                  <li key={item.key}>
                    <Link to={`/kalender?termin=${item.event.id}&tag=${item.originalOn}`} className={rowLink}>
                      <span aria-hidden className={cn('h-8 w-1 shrink-0 rounded-full', colorClasses(item.color).swatch)} />
                      <span className="min-w-0 flex-1 py-1.5">
                        <span className="block [overflow-wrap:anywhere]">{item.title}</span>
                        <span className="block text-sm text-muted-foreground tabular-nums">{shortWhen(item, day, today)}</span>
                      </span>
                      {item.event.visibility === 'private' ? (
                        <>
                          <Lock aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                          <span className="sr-only">, {t('calendar.private')}</span>
                        </>
                      ) : null}
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      ) : (
        <p className="border-t border-border px-3 pt-3 pb-2 text-sm text-muted-foreground">{t('calendar.tile.none')}</p>
      )}

      {more ? <p className="px-3 pb-1 text-sm text-muted-foreground">{t('calendar.tile.more')}</p> : null}

      {canWrite ? (
        <div className="flex border-t border-border pt-1">
          <Link to="/kalender?neu=termin" className={cn(rowLink, 'gap-2 text-sm font-semibold')}>
            <Plus aria-hidden className="size-4 text-mod-calendar" />
            {t('calendar.new')}
          </Link>
        </div>
      ) : null}
    </section>
  );
}
