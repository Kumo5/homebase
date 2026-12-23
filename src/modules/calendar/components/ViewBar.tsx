import { ChevronLeft, ChevronRight } from 'lucide-react';
import { LOCALE, t } from '@/shared/i18n';
import { addDays, toDate } from '@/shared/lib/days';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import { CALENDAR_VIEWS, weekStart, type CalendarView } from '../data/periods';

/** Umschalter Tag | Woche | Monat | Jahr | Agenda */
export function ViewSwitcher({ view, onChange }: { view: CalendarView; onChange: (view: CalendarView) => void }) {
  return (
    <div role="group" aria-label={t('calendar.view.label')} className="grid w-full max-w-xl grid-cols-5 gap-1 rounded-xl bg-muted p-1">
      {CALENDAR_VIEWS.map((name) => (
        <button
          key={name}
          type="button"
          aria-pressed={view === name}
          onClick={() => onChange(name)}
          className={cn(
            'min-h-11 rounded-lg px-1 text-sm font-medium transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none',
            view === name ? 'bg-primary font-semibold text-primary-foreground' : 'text-muted-foreground hover:text-foreground',
          )}
        >
          {t(`calendar.view.${name}`)}
        </button>
      ))}
    </div>
  );
}

const format = (day: string, options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(LOCALE, options).format(toDate(day));

/** Überschrift des gezeigten Zeitraums, kurz genug fürs Handy */
export function periodTitle(view: CalendarView, day: string): string {
  if (view === 'jahr') return day.slice(0, 4);
  if (view === 'monat') return format(day, { month: 'long', year: 'numeric' });
  const dated: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric' };
  if (view === 'woche') {
    const from = weekStart(day);
    return new Intl.DateTimeFormat(LOCALE, dated).formatRange(toDate(from), toDate(addDays(from, 6)));
  }
  const text = format(day, { weekday: 'short', ...dated });
  return view === 'agenda' ? t('calendar.view.from', { day: text }) : text;
}

/** Zurück, Zeitraum, vor und „Heute“ */
export function PeriodBar({
  view,
  day,
  isNow,
  onShift,
  onToday,
}: {
  view: CalendarView;
  day: string;
  /** Der heutige Tag ist gewählt: „Heute“ hat nichts zu tun */
  isNow: boolean;
  onShift: (step: 1 | -1) => void;
  onToday: () => void;
}) {
  const arrows = view !== 'agenda';
  return (
    <div className="flex min-h-11 items-center gap-1">
      {arrows ? (
        <Button variant="ghost" size="icon" className="-ml-2" onClick={() => onShift(-1)} aria-label={t(`calendar.prev.${view}`)}>
          <ChevronLeft />
        </Button>
      ) : null}
      <h2 aria-live="polite" className="min-w-0 text-[17px] font-semibold [overflow-wrap:anywhere]">
        {periodTitle(view, day)}
      </h2>
      {arrows ? (
        <Button variant="ghost" size="icon" onClick={() => onShift(1)} aria-label={t(`calendar.next.${view}`)}>
          <ChevronRight />
        </Button>
      ) : null}
      {isNow ? null : (
        <Button variant="outline" className="ml-auto" onClick={onToday}>
          {t('day.today')}
        </Button>
      )}
    </div>
  );
}
