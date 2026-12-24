import { ChevronDown, ChevronLeft, ChevronRight, ZoomIn, ZoomOut } from 'lucide-react';
import { LOCALE, t } from '@/shared/i18n';
import { addDays, toDate } from '@/shared/lib/days';
import { useIsPhone } from '@/shared/lib/useMediaQuery';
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

/** Überschrift des gezeigten Zeitraums; `short` fürs Handy, dort stehen fünf Knöpfe daneben */
export function periodTitle(view: CalendarView, day: string, short = false): string {
  if (view === 'jahr') return day.slice(0, 4);
  if (view === 'monat') return format(day, { month: short ? 'short' : 'long', year: 'numeric' });
  const dated: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric' };
  if (view === 'woche') {
    const from = weekStart(day);
    return new Intl.DateTimeFormat(LOCALE, dated).formatRange(toDate(from), toDate(addDays(from, 6)));
  }
  const text = format(day, { weekday: 'short', ...dated });
  return view === 'agenda' ? t('calendar.view.from', { day: text }) : text;
}

export type Zoom = {
  /** null = am Ende */
  onIn: (() => void) | null;
  onOut: (() => void) | null;
  /** für Bildschirmleser */
  name: string;
};

/** Zurück, Zeitraum (Tipp springt zu einem Datum), vor, Zoom und „Heute“ */
export function PeriodBar({
  view,
  day,
  today,
  arrows,
  zoom,
  onJump,
  onShift,
  onToday,
}: {
  view: CalendarView;
  day: string;
  today: string;
  /** So weit blättern die Pfeile; null = keine (Agenda) */
  arrows: Exclude<CalendarView, 'agenda'> | null;
  zoom: Zoom | null;
  onJump: () => void;
  onShift: (step: 1 | -1) => void;
  onToday: () => void;
}) {
  const phone = useIsPhone();
  /** Der heutige Tag ist gewählt: „Heute“ hat nichts zu tun */
  const isNow = day === today;
  return (
    <div className="flex min-h-11 items-center gap-1">
      {arrows ? (
        <Button variant="ghost" size="icon" className="-ml-2" onClick={() => onShift(-1)} aria-label={t(`calendar.prev.${arrows}`)}>
          <ChevronLeft />
        </Button>
      ) : null}
      <h2 aria-live="polite" className="min-w-0">
        <button
          type="button"
          aria-haspopup="dialog"
          title={t('calendar.jump.title')}
          onClick={onJump}
          className="flex min-h-11 items-center gap-1 rounded-lg px-1 text-left text-[17px] leading-tight font-semibold hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
        >
          {periodTitle(view, day, phone)}
          <ChevronDown aria-hidden className="size-4 shrink-0 text-muted-foreground" />
        </button>
      </h2>
      {arrows ? (
        <Button variant="ghost" size="icon" onClick={() => onShift(1)} aria-label={t(`calendar.next.${arrows}`)}>
          <ChevronRight />
        </Button>
      ) : null}
      <div className="ml-auto flex shrink-0 items-center">
        {zoom ? (
          <>
            <Button variant="ghost" size="icon" disabled={!zoom.onOut} onClick={() => zoom.onOut?.()} aria-label={t('calendar.zoom.out')} title={t('calendar.zoom.out')}>
              <ZoomOut />
            </Button>
            <Button variant="ghost" size="icon" disabled={!zoom.onIn} onClick={() => zoom.onIn?.()} aria-label={t('calendar.zoom.in')} title={t('calendar.zoom.in')}>
              <ZoomIn />
            </Button>
            <span role="status" className="sr-only">
              {zoom.name}
            </span>
          </>
        ) : null}
        {/* Behält seinen Platz, sonst spränge die Zeile beim Blättern */}
        {phone ? (
          <Button variant="ghost" size="icon" className={cn(isNow && 'invisible')} onClick={onToday} aria-label={t('day.today')} title={t('day.today')}>
            <span aria-hidden className="flex size-6 items-center justify-center rounded-md border-2 border-t-4 border-current text-[11px] leading-none font-bold tabular-nums">
              {Number(today.slice(8))}
            </span>
          </Button>
        ) : (
          <Button variant="outline" className={cn('ml-2', isNow && 'invisible')} onClick={onToday}>
            {t('day.today')}
          </Button>
        )}
      </div>
    </div>
  );
}
