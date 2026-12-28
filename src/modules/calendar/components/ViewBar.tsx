import { useLayoutEffect, useRef } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight, Plus, X } from 'lucide-react';
import { LOCALE, t } from '@/shared/i18n';
import { toDate } from '@/shared/lib/days';
import { animate } from '@/shared/lib/motion';
import { useIsApp, useIsNarrow } from '@/shared/lib/useMediaQuery';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import type { CalendarView } from '../data/periods';
import { CalendarMenu, nameOf, type Filters, type Zoom } from './CalendarMenu';

const format = (day: string, options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(LOCALE, options).format(toDate(day));

/** Überschrift des gezeigten Zeitraums; `short` fürs Handy: kurzer Monat, das Jahr am Tag nur, wenn es nicht das jetzige ist */
function periodTitle(view: CalendarView, day: string, today: string, short: boolean): string {
  if (view === 'jahr') return day.slice(0, 4);
  // In der Woche stehen die Tage selbst in der Leiste darunter
  if (view === 'monat' || view === 'woche') return format(day, { month: short ? 'short' : 'long', year: 'numeric' });
  const text = format(day, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    ...(short && day.slice(0, 4) === today.slice(0, 4) ? {} : { year: 'numeric' }),
  });
  return view === 'agenda' ? t('calendar.view.from', { day: text }) : text;
}

/**
 * Die einzige Zeile über dem Kalender: Menü, Zeitraum (Tipp springt zu einem Datum), „Heute“ und „Neuer Termin“.
 * Ersetzt hier den PageHeader, damit der Kalender möglichst viel Platz bekommt; auch er hält dem Sync-Symbol rechts Platz frei.
 */
export function CalendarHeader({
  view,
  day,
  today,
  arrows,
  zoom,
  onView,
  onJump,
  onShift,
  onToday,
  onCreate,
  ...filters
}: Filters & {
  view: CalendarView;
  day: string;
  today: string;
  /** So weit blättern die Pfeile (nicht am Handy, dort wischt man); null = keine */
  arrows: Exclude<CalendarView, 'agenda'> | null;
  zoom: Zoom | null;
  onView: (view: CalendarView) => void;
  onJump: () => void;
  onShift: (step: 1 | -1) => void;
  onToday: () => void;
  /** fehlt bei Gästen */
  onCreate?: () => void;
}) {
  const narrow = useIsNarrow();
  /** Handy und iPad: wischen oder den Titel antippen, wie überall ohne Pfeile */
  const isApp = useIsApp();
  /** Der heutige Tag ist gewählt: „Heute“ hat nichts zu tun, behält aber seinen Platz */
  const isNow = day === today;
  const title = periodTitle(view, day, today, narrow);
  const { person, onPerson } = filters;
  const only = person ? (person.isMe ? t('calendar.person.onlyMe') : t('calendar.person.only', { name: nameOf(person) })) : '';
  return (
    <header className="flex flex-col gap-1">
      <div className="flex page-top min-h-11 items-center gap-1">
        <CalendarMenu {...filters} view={view} onView={onView} zoom={zoom} />
        <h1 aria-live="polite" className="min-w-0">
          <button
            type="button"
            aria-haspopup="dialog"
            title={t('calendar.jump.title')}
            onClick={onJump}
            className="flex min-h-11 items-center gap-1 rounded-lg px-1 text-left text-lg leading-tight font-semibold hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none md:text-xl"
          >
            <span className="sr-only">{t('module.calendar')}: </span>
            <Title text={title} />
            <ChevronDown aria-hidden className="size-4 shrink-0 text-muted-foreground" />
          </button>
        </h1>
        {arrows && !isApp ? (
          <>
            <Button variant="ghost" size="icon" onClick={() => onShift(-1)} aria-label={t(`calendar.prev.${arrows}`)}>
              <ChevronLeft />
            </Button>
            <Button variant="ghost" size="icon" onClick={() => onShift(1)} aria-label={t(`calendar.next.${arrows}`)}>
              <ChevronRight />
            </Button>
          </>
        ) : null}
        <div className="ml-auto flex shrink-0 items-center">
          <Button variant="ghost" size="icon" className={cn(isNow && 'invisible')} onClick={onToday} aria-label={t('day.today')} title={t('day.today')}>
            <span aria-hidden className="flex size-6 items-center justify-center rounded-md border-2 border-t-4 border-current text-[11px] leading-none font-bold tabular-nums">
              {Number(today.slice(8))}
            </span>
          </Button>
          {onCreate ? (
            <Button variant="ghost" size="icon" onClick={onCreate} aria-label={t('calendar.new')} title={t('calendar.new')}>
              <Plus className="size-6" />
            </Button>
          ) : null}
        </div>
        {zoom ? (
          <span role="status" className="sr-only">
            {zoom.name}
          </span>
        ) : null}
      </div>
      {/* Bleibt sichtbar, sonst fehlten unbemerkt Termine */}
      {person ? (
        <button
          type="button"
          onClick={() => onPerson(null)}
          aria-label={t('calendar.person.clear', { text: only })}
          className="flex min-h-11 max-w-full items-center gap-2 self-start rounded-full border border-mod-calendar bg-mod-calendar/10 px-4 text-sm font-medium focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
        >
          <span className="truncate">{only}</span>
          <X aria-hidden className="size-4 shrink-0" />
        </button>
      ) : null}
    </header>
  );
}

/** Der Zeitraum blendet beim Wechsel kurz über */
function Title({ text }: { text: string }) {
  const element = useRef<HTMLSpanElement>(null);
  const before = useRef(text);
  useLayoutEffect(() => {
    if (before.current !== text && element.current) animate(element.current, [{ opacity: 0 }, { opacity: 1 }], 180);
    before.current = text;
  }, [text]);
  return (
    <span ref={element} className="min-w-0">
      {text}
    </span>
  );
}
