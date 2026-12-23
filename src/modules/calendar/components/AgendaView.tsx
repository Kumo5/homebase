import { useMemo } from 'react';
import { t } from '@/shared/i18n';
import { dayLabel } from '@/shared/lib/days';
import { Button } from '@/shared/ui/button';
import { agenda, earlierStart, laterEnd } from '../data/occurrences';
import { EventList, type ViewProps } from './PeriodViews';

/** Termine der Reihe nach von `from` bis `to`. Den Zeitraum hält die Seite: Sie braucht ihn beim Speichern. */
export function AgendaView({
  rows,
  from,
  to,
  today,
  members,
  onOpen,
  onExtend,
}: Pick<ViewProps, 'rows' | 'today' | 'members' | 'onOpen'> & {
  from: string;
  to: string;
  onExtend: (range: { from: string; to: string }) => void;
}) {
  const days = useMemo(() => agenda(rows, from, to), [rows, from, to]);
  const nextEnd = useMemo(() => laterEnd(rows, to), [rows, to]);
  const nextStart = useMemo(() => earlierStart(rows, from), [rows, from]);
  return (
    <div className="flex max-w-3xl flex-col gap-4">
      {nextStart ? (
        <Button variant="ghost" className="self-start text-muted-foreground" onClick={() => onExtend({ from: nextStart, to })}>
          {t('calendar.earlier')}
        </Button>
      ) : null}
      {days.map((entry) => (
        <section key={entry.day} aria-label={dayLabel(entry.day, today)} className="flex flex-col gap-2">
          <h2 className="px-1 text-sm font-semibold text-muted-foreground">{dayLabel(entry.day, today)}</h2>
          <EventList items={entry.items} day={entry.day} today={today} members={members} onOpen={onOpen} />
        </section>
      ))}
      {days.length ? null : <p className="rounded-xl bg-muted px-4 py-3 text-muted-foreground">{t('calendar.empty')}</p>}
      {nextEnd ? (
        <Button variant="outline" className="self-start" onClick={() => onExtend({ from, to: nextEnd })}>
          {t('calendar.later')}
        </Button>
      ) : null}
    </div>
  );
}
