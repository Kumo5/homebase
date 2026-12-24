import { useId, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { selectClass } from '@/shared/catalog/ItemFields';
import { LOCALE, t } from '@/shared/i18n';
import { MAX_DAY, toDate } from '@/shared/lib/days';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/shared/ui/dialog';
import { yearMonths } from '../data/periods';
import { isEventDay, MIN_EVENT_DAY } from '../data/tables';

const short = new Intl.DateTimeFormat(LOCALE, { month: 'short' });
const long = new Intl.DateTimeFormat(LOCALE, { month: 'long', year: 'numeric' });
const FIRST_YEAR = Number(MIN_EVENT_DAY.slice(0, 4));
const LAST_YEAR = Number(MAX_DAY.slice(0, 4));

/** Zu einem Monat oder einem genauen Tag springen */
export function JumpDialog({ open, day, today, onJump, onClose }: { open: boolean; day: string; today: string; onJump: (day: string) => void; onClose: () => void }) {
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent
        // Nicht gleich ins Datumsfeld: Am Handy ginge sofort eine Auswahl auf
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          (event.currentTarget as HTMLElement | null)?.focus();
        }}
      >
        <DialogHeader>
          <DialogTitle>{t('calendar.jump.title')}</DialogTitle>
          <DialogDescription className="sr-only">{t('calendar.jump.text')}</DialogDescription>
        </DialogHeader>
        <JumpForm day={day} today={today} onJump={onJump} />
      </DialogContent>
    </Dialog>
  );
}

function JumpForm({ day, today, onJump }: { day: string; today: string; onJump: (day: string) => void }) {
  const id = useId();
  const [year, setYear] = useState(Number(day.slice(0, 4)));
  const [date, setDate] = useState(day);
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <Button variant="ghost" size="icon" disabled={year <= FIRST_YEAR} onClick={() => setYear(year - 1)} aria-label={t('calendar.prev.jahr')}>
          <ChevronLeft />
        </Button>
        <span aria-live="polite" className="text-[17px] font-semibold tabular-nums">
          {year}
        </span>
        <Button variant="ghost" size="icon" disabled={year >= LAST_YEAR} onClick={() => setYear(year + 1)} aria-label={t('calendar.next.jahr')}>
          <ChevronRight />
        </Button>
      </div>
      <div className="grid grid-cols-4 gap-1">
        {yearMonths(`${year}-01-01`).map((first) => {
          const month = first.slice(0, 7);
          return (
            <Button
              key={first}
              variant={month === day.slice(0, 7) ? 'default' : 'outline'}
              className="px-1"
              aria-label={long.format(toDate(first))}
              // Im laufenden Monat ist heute gemeint, sonst der Erste
              onClick={() => onJump(month === today.slice(0, 7) ? today : first)}
            >
              {short.format(toDate(first))}
            </Button>
          );
        })}
      </div>
      <form
        className="flex flex-col gap-1.5"
        onSubmit={(event) => {
          event.preventDefault();
          if (isEventDay(date)) onJump(date);
        }}
      >
        <label htmlFor={id} className="text-sm font-medium">
          {t('calendar.jump.day')}
        </label>
        <div className="flex gap-2">
          <input id={id} type="date" value={date} min={MIN_EVENT_DAY} max={MAX_DAY} onChange={(event) => setDate(event.target.value)} className={cn(selectClass, 'min-w-0 flex-1')} />
          <Button type="submit" disabled={!isEventDay(date)}>
            {t('calendar.jump.show')}
          </Button>
        </div>
      </form>
    </div>
  );
}
