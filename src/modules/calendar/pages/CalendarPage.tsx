import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router';
import { Calendar } from 'lucide-react';
import { reportError, toUserMessage } from '@/shared/errors/errors';
import { t } from '@/shared/i18n';
import { addDays, dayLabel } from '@/shared/lib/days';
import { animate } from '@/shared/lib/motion';
import { useIsApp } from '@/shared/lib/useMediaQuery';
import { useToday } from '@/shared/lib/useToday';
import { useData } from '@/shared/sync/DataProvider';
import { EmptyState } from '@/shared/ui/empty-state';
import { LoadingScreen } from '@/shared/ui/loading-screen';
import { notify } from '@/shared/ui/notify';
import { ConfirmDialog } from '@/shared/ui/confirm-dialog';
import { GestureZone, type Gestures } from '@/shared/ui/gesture-zone';
import { ReadOnlyNotice } from '@/shared/ui/read-only-notice';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/shared/ui/sheet';
import { calendarTasks, completeTask, isCleaning, taskAddress, CLEANING_MODULE_ID, TASKS_MODULE_ID, useTasks, type TaskEntry } from '@/modules/tasks/api';
import { calendarMoney, FINANCE_MODULE_ID, financeAddress, hasCalendarDay, moneyLines, useFinance, type MoneyEntry, type MoneyLine } from '@/modules/finance/api';
import { dishAddress, RECIPES_MODULE_ID, useDishLines } from '@/modules/recipes/api';
import { holidayOn } from '@/shared/lib/holidays';
import { useHiddenModules } from '@/shared/modules/hiddenModules';
import { AgendaView } from '../components/AgendaView';
import { EventDetails } from '../components/EventDetails';
import { EventForm } from '../components/EventForm';
import { NO_DISHES, NO_MONEY, NO_TASKS, type DayExtras } from '../components/DayExtras';
import { fullDay, shortWhen } from '../components/describe';
import type { Zoom } from '../components/CalendarMenu';
import { MonthView } from '../components/MonthView';
import { DayBlock, DayView, useDays, WeekStrip, YearView, type ViewProps } from '../components/PeriodViews';
import { CalendarHeader } from '../components/ViewBar';
import { JumpDialog } from '../components/JumpDialog';
import { ScopeDialog } from '../components/ScopeDialog';
import { MoveZone } from '../components/MoveZone';
import { eventMatches, moneyMatches, rememberDishes, rememberMoney, rememberTasks, showsDishes, showsMoney, showsTasks, taskMatches } from '../data/filter';
import { newEvent, newEventOn } from '../data/form';
import {
  defaultMonthLevel,
  HOUR_DEFAULT,
  lastHourSize,
  lastMonthLevel,
  pinchHour,
  rememberHourSize,
  rememberMonthLevel,
  stepHour,
  stepMonth,
  type MonthLevel,
} from '../data/gestures';
import { useCalendar } from '../data/hooks';
import { isDetached, moved, movedSeries, moveEvent, seriesInput, undoMove, type MoveTo } from '../data/move';
import {
  cancelledDays,
  findOccurrence,
  lastShownDay,
  hasSingleChanges,
  nearestOccurrence,
  plannedDay,
  type Occurrence,
} from '../data/occurrences';
import { CALENDAR_VIEWS, isView, periodOf, shift, type CalendarView } from '../data/periods';
import {
  cancelDay,
  canMakePrivate,
  createEvent,
  deleteEvent,
  resetDay,
  restoreDay,
  restoreEvent,
  updateDay,
  updateEvent,
  type EventInput,
} from '../data/repository';
import { isEventDay } from '../data/tables';

/** So weit reicht die Agenda beim Öffnen */
const AHEAD_DAYS = 92;

type Open =
  | { kind: 'details'; eventId: string; day: string }
  /** Tag aus dem großen Monat, seine Termine als Blatt */
  | { kind: 'day'; eventId: null; day: string }
  | { kind: 'form'; mode: 'new' | 'single' | 'all' | 'one'; eventId: string | null; day: string; start: EventInput };

function showError(error: unknown, context: string) {
  reportError(error, context);
  notify.error(toUserMessage(error));
}

export default function CalendarPage() {
  const { householdId } = useData();
  // Beim Haushaltswechsel beginnt die Seite frisch (offenes Blatt); Ansicht und Tag bleiben
  return <CalendarContent key={householdId} />;
}

function CalendarContent() {
  const { db, userId, householdId, households, canWrite } = useData();
  const ctx = { userId, householdId };
  const data = useCalendar();
  const today = useToday();
  const [params, setParams] = useSearchParams();
  const isApp = useIsApp();
  const [open, setOpen] = useState<Open | null>(null);
  const [asking, setAsking] = useState<'edit' | 'delete' | null>(null);
  /** Verschobener Termin einer Serie: noch nichts gespeichert, erst wird gefragt */
  const [moving, setMoving] = useState<{ item: Occurrence; to: MoveTo; reset: boolean } | null>(null);

  const navigate = useNavigate();

  // Personenfilter: bewusst nicht gemerkt, sonst fehlten beim nächsten Öffnen unbemerkt Termine
  const [personId, setPersonId] = useState<string | null>(null);
  const person = data?.members.find((m) => m.id === personId) ?? null;
  const all = data?.rows;
  const rows = useMemo(() => {
    if (!all || !data || !person) return all;
    const present = new Set(data.members.map((m) => m.id));
    return { ...all, keep: (o: Pick<Occurrence, 'participants' | 'event'>) => eventMatches(o, person, present) };
  }, [all, data, person]);

  // Aufgaben: nur gerechnet, nie kopiert. Ist der Bereich auf diesem Gerät ausgeblendet, fehlen sie auch hier.
  const tasksData = useTasks();
  const hiddenModules = useHiddenModules().hidden;
  const todosHidden = hiddenModules.has(TASKS_MODULE_ID);
  const choresHidden = hiddenModules.has(CLEANING_MODULE_ID);
  const tasksAvailable = !todosHidden || !choresHidden;
  const [tasksOn, setTasksOn] = useState(showsTasks);
  const visibleTasks = tasksAvailable && tasksOn ? tasksData : undefined;
  const tasksIn = useMemo(() => {
    const cache = new Map<string, ReadonlyMap<string, readonly TaskEntry[]>>();
    return (from: string, to: string) => {
      const known = cache.get(from + to);
      if (known) return known;
      const days = new Map<string, TaskEntry[]>();
      if (visibleTasks) {
        for (const entry of calendarTasks(visibleTasks, from, to, today)) {
          if (isCleaning(entry.task) ? choresHidden : todosHidden) continue;
          if (person && !taskMatches(entry, person)) continue;
          const list = days.get(entry.day);
          if (list) list.push(entry);
          else days.set(entry.day, [entry]);
        }
      }
      cache.set(from + to, days);
      return days;
    };
  }, [visibleTasks, person, today, todosHidden, choresHidden]);
  // Abbuchungen und Fristen: ebenso nur gerechnet. Gäste bekommen aus useFinance nichts.
  const finance = useFinance();
  const moneyAvailable = canWrite && !hiddenModules.has(FINANCE_MODULE_ID);
  const [moneyOn, setMoneyOn] = useState(showsMoney);
  const visibleMoney = moneyAvailable && moneyOn ? finance?.entries : undefined;
  const money = useMemo(() => {
    const list = (from: string, to: string) => (visibleMoney ? calendarMoney(visibleMoney, from, to, today).filter((e) => !person || moneyMatches(e, person)) : []);
    // Je Monat gemerkt: Monat, Woche und Agenda fragen Tag für Tag
    const months = new Map<string, ReadonlyMap<string, readonly MoneyLine[]>>();
    const monthOf = (day: string) => {
      const key = day.slice(0, 7);
      const known = months.get(key);
      if (known) return known;
      const days = new Map<string, MoneyEntry[]>();
      for (const e of list(`${key}-01`, `${key}-31`)) days.set(e.day, [...(days.get(e.day) ?? []), e]);
      const lines = new Map([...days].map(([d, entries]) => [d, moneyLines(entries)]));
      months.set(key, lines);
      return lines;
    };
    return {
      money: (d: string) => monthOf(d).get(d) ?? NO_MONEY,
      moneyDays: (from: string, to: string) => [...new Set(list(from, to).map((e) => e.day))],
    };
  }, [visibleMoney, person, today]);
  // Geplante Gerichte, auch für Gäste und für jede gewählte Person
  const dishLines = useDishLines();
  const dishesAvailable = !hiddenModules.has(RECIPES_MODULE_ID);
  const [dishesOn, setDishesOn] = useState(showsDishes);
  const visibleDishes = dishesAvailable && dishesOn ? dishLines : undefined;
  const region = households.find((h) => h.id === householdId)?.region ?? null;
  const holiday = useCallback((d: string) => holidayOn(region, d), [region]);
  const extras = useMemo<DayExtras>(
    () => ({
      tasksIn,
      holiday,
      ...money,
      dishes: (d) => visibleDishes?.get(d) ?? NO_DISHES,
      dishDays: (from, to) => [...(visibleDishes?.keys() ?? [])].filter((d) => d >= from && d <= to).sort(),
      onOpenDish: (line) => void navigate(dishAddress(line), { replace: isApp }),
      showPot: !finance?.personal,
      onOpenMoney: ({ row }) => void navigate(financeAddress(row.id), { replace: isApp }),
      ...(canWrite
        ? {
            onComplete: ({ task }: TaskEntry) => {
              completeTask(db, { userId, householdId }, task.id, task.due_on).catch((e: unknown) => showError(e, 'Aufgabe abhaken'));
            },
            onOpenTask: ({ task }: TaskEntry) => void navigate(taskAddress(task), { replace: isApp }),
          }
        : {}),
    }),
    [tasksIn, holiday, money, visibleDishes, finance?.personal, canWrite, db, userId, householdId, navigate, isApp],
  );

  // Ansicht und Tag stehen in der Adresse. Ohne Ansicht (Startseite, Seitenleiste) beginnt der Kalender immer mit dem Monat, ohne Tag heute.
  const named = params.get('ansicht');
  const view: CalendarView = isView(named) ? named : 'monat';
  const wantedDay = params.get('datum');
  const day = isEventDay(wantedDay) ? wantedDay : today;
  /** Aufgeklappte Agenda („Frühere/Spätere Termine zeigen“), gilt nur für den Tag, ab dem sie gerade zeigt */
  const [stretched, setStretched] = useState<{ day: string; from: string; to: string } | null>(null);
  const agendaRange = stretched?.day === day ? stretched : { from: day, to: addDays(day, AHEAD_DAYS) };
  /** `push`: eigener Schritt im Verlauf, damit „Zurück“ vom Tag wieder zum Monat oder Jahr führt */
  const show = (nextView: CalendarView, nextDay: string, push = false) => {
    if (!isEventDay(nextDay)) return;
    const address = (v: CalendarView, d: string) => ({ ansicht: v, ...(d === today ? {} : { datum: d }) });
    // Woher man kommt, muss in der Adresse stehen, sonst zeigt „Zurück“ den Monat statt der verlassenen Ansicht
    if (push && !isView(named)) setParams(address(view, day), { replace: true });
    setParams(address(nextView, nextDay), { replace: !push });
  };

  // Größe des Monats und der Zeitleiste, je Gerät gemerkt
  const [chosenLevel, setChosenLevel] = useState(lastMonthLevel);
  const level = chosenLevel ?? defaultMonthLevel(isApp);
  // Tipp auf „Kalender“ in der Leiste, während er schon offen ist: auch dann beginnt er mit einem ganzen Monat
  const { key: visit } = useLocation();
  const plain = !isView(named);
  useEffect(() => {
    if (plain) setChosenLevel((now) => (now === 0 ? lastMonthLevel() : now));
  }, [visit, plain]);
  const setLevel = (next: MonthLevel) => {
    if (next === level) return;
    setChosenLevel(next);
    rememberMonthLevel(next);
  };
  const [hourPx, setHourPx] = useState(lastHourSize);
  const anchor = useRef<number | null>(null);
  const setHour = (next: number) => {
    anchor.current = null;
    setHourPx(next);
    rememberHourSize(next);
  };
  const hasGrid = view === 'tag' || view === 'woche';
  /** So weit blättern Pfeile und Wischen */
  const span = view === 'agenda' ? null : view === 'monat' && level === 0 ? 'woche' : view;
  const [jumping, setJumping] = useState(false);

  /** Zoom mit zwei Fingern: Größe am Anfang und zuletzt */
  const pinched = useRef({ from: 0, to: 0 });
  const swipe = (by: typeof span): Gestures['swipe'] =>
    by ? { can: (step) => periodOf(by, shift(by, day, step)).from !== periodOf(by, day).from, go: (step) => show(view, shift(by, day, step)) } : null;
  /** In der Woche wischt man unter der Leiste von Tag zu Tag */
  const inner = view === 'woche' ? 'tag' : span;
  const pinch: Gestures['pinch'] = hasGrid
    ? {
        start: () => (pinched.current = { from: hourPx, to: hourPx }),
        move: (factor, y) => {
          anchor.current = y;
          pinched.current.to = pinchHour(pinched.current.from, factor);
          setHourPx(pinched.current.to);
        },
        end: () => rememberHourSize(pinched.current.to),
      }
    : null;

  // Beim Wechsel der Ansicht wächst der Kalender kurz heran, aus dem Jahr heraus dort, wo der Monat stand
  const stage = useRef<HTMLDivElement>(null);
  const cameFrom = useRef<{ x: number; y: number } | null>(null);
  const shownView = useRef(view);
  const ready = Boolean(data && rows);
  useLayoutEffect(() => {
    const before = shownView.current;
    shownView.current = view;
    const element = stage.current;
    if (before === view || !element) return;
    const point = cameFrom.current;
    cameFrom.current = null;
    const closer = CALENDAR_VIEWS.indexOf(view) > CALENDAR_VIEWS.indexOf(before);
    element.style.transformOrigin = point ? `${point.x}px ${point.y}px` : '50% 25%';
    animate(element, [{ opacity: 0, transform: `scale(${point ? 0.6 : closer ? 0.95 : 1.05})` }, { opacity: 1, transform: 'none' }], 220);
  }, [view, ready]);
  const zoomButton = <T,>(now: T, next: T, set: (value: T) => void) => (next === now ? null : () => set(next));
  const zoom: Zoom | null =
    view === 'monat'
      ? { onIn: zoomButton(level, stepMonth(level, 1), setLevel), onOut: zoomButton(level, stepMonth(level, -1), setLevel), name: t(`calendar.zoom.${level}`) }
      : hasGrid
        ? { onIn: zoomButton(hourPx, stepHour(hourPx, 1), setHour), onOut: zoomButton(hourPx, stepHour(hourPx, -1), setHour), name: t('calendar.zoom.hours', { percent: Math.round((hourPx / HOUR_DEFAULT) * 100) }) }
        : null;

  const item = rows && open?.eventId ? findOccurrence(rows, open.eventId, open.day) : undefined;
  const peek = open?.kind === 'day' ? open.day : null;
  // Von jemand anderem gelöscht oder abgesagt, während die Einzelheiten offen sind: Blatt und Auswahl schließen. Das Formular
  // bleibt offen, damit Getipptes nicht verschwindet; das Speichern meldet dann, dass es den Termin nicht mehr gibt.
  const vanished = Boolean(rows) && open?.kind === 'details' && !item;
  useEffect(() => {
    if (!vanished) return;
    setOpen(null);
    setAsking(null);
  }, [vanished]);

  // Einmalige Adressen von der Startseite: ?termin=<id>&tag=<tag> öffnet ihn, ?neu=termin das leere Blatt
  const openId = params.get('termin');
  const openDay = params.get('tag');
  const wantsNew = params.get('neu') === 'termin';
  useEffect(() => {
    if (!rows || (!openId && !wantsNew)) return;
    if (openId) {
      // Genau dieser Tag der Serie fällt aus oder liegt jetzt anders: dann ihr nächster
      const event = rows.events.find((e) => e.id === openId);
      const near = event && !findOccurrence(rows, openId, openDay ?? '') ? nearestOccurrence(rows, event, today) : null;
      setOpen({ kind: 'details', eventId: openId, day: near?.originalOn ?? openDay ?? '' });
    }
    else if (canWrite) setOpen({ kind: 'form', mode: 'new', eventId: null, day: today, start: newEvent(today) });
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        for (const key of ['termin', 'tag', 'neu']) next.delete(key);
        return next;
      },
      { replace: true },
    );
  }, [rows, openId, openDay, wantsNew, canWrite, today, setParams]);

  // Auch auf Aufgaben und Finanzen warten, sonst blitzt in der Agenda kurz „Noch keine Termine“ auf
  if (!data || !rows || (tasksAvailable && tasksOn && !tasksData) || (moneyAvailable && moneyOn && !finance) || (dishesAvailable && dishesOn && !dishLines)) return <LoadingScreen label={t('module.calendar')} />;

  const others = data.members.some((m) => !m.isMe);
  const active = new Set(data.members.map((m) => m.id));
  const shown = vanished ? null : open;
  // Fürs Formular der Termin selbst: Auch wenn gerade der angetippte Tag abgesagt wird, soll die Warnung kommen
  const editing = open?.eventId ? rows.events.find((e) => e.id === open.eventId) : undefined;

  const create = (start: EventInput) => setOpen({ kind: 'form', mode: 'new', eventId: null, day: start.starts_on, start });

  const inputOf = (o: Occurrence, scope: 'one' | 'all'): EventInput => {
    const day = scope === 'one' ? o : plannedDay(o.event, o.event.starts_on);
    return {
      title: day.title,
      starts_on: day.starts_on,
      start_time: day.start_time,
      ends_on: day.ends_on,
      end_time: day.end_time,
      location: day.location,
      notes: day.notes,
      color: day.color,
      // Wer nicht mehr dabei ist, fällt weg
      participants: day.participants.filter((id) => active.has(id)),
      recurrence: scope === 'one' ? null : o.event.recurrence,
      reminder_minutes: o.event.reminder_minutes ?? null,
      visibility: o.event.visibility,
    };
  };

  const edit = (o: Occurrence, scope: 'one' | 'all') =>
    setOpen({
      kind: 'form',
      mode: !o.isSeries ? 'single' : scope,
      eventId: o.event.id,
      day: o.originalOn,
      start: inputOf(o, o.isSeries ? scope : 'all'),
    });

  async function remove(o: Occurrence, scope: 'one' | 'all') {
    try {
      if (o.isSeries && scope === 'one') {
        await cancelDay(db, ctx, o.event.id, o.originalOn);
        notify.undo(t('calendar.cancelled', { title: o.title, day: dayLabel(o.starts_on, today) }), () => {
          restoreDay(db, ctx, o.event.id, o.originalOn).catch((e: unknown) => showError(e, 'Termin wieder eintragen'));
        });
      } else {
        await deleteEvent(db, ctx, o.event.id);
        notify.undo(t('calendar.deleted', { title: o.event.title }), () => {
          restoreEvent(db, o.event.id).catch((e: unknown) => showError(e, 'Termin wiederherstellen'));
        });
      }
      setOpen(null);
    } catch (error) {
      showError(error, 'Termin löschen');
    }
  }

  async function save(input: EventInput, base: EventInput) {
    if (open?.kind !== 'form') return;
    try {
      if (!open.eventId) await createEvent(db, ctx, input);
      else if (open.mode === 'one') await updateDay(db, ctx, open.eventId, open.day, input, new Date(), base);
      else await updateEvent(db, ctx, open.eventId, input, new Date(), base);
      // Außerhalb des Gezeigten? Dann dorthin gehen, sonst wirkt der Termin verschwunden. Eine Serie, die früher begonnen
      // hat (Geburtstag), geht hier weiter; „Alle Termine“ ändern bleibt, wo man ist.
      const { from, to } = inner ? periodOf(inner, day) : agendaRange;
      const outside = input.starts_on > to || (!input.recurrence && lastShownDay(input) < from);
      const moved = input.starts_on !== base.starts_on || !open.eventId;
      if (open.mode !== 'all' && moved && outside) show(view, input.starts_on);
      // Blendet der Filter ihn aus, wirkte er ebenfalls verschwunden
      if (person && !eventMatches({ participants: input.participants, event: { visibility: input.visibility } }, person, active)) setPersonId(null);
      setOpen(null);
    } catch (error) {
      showError(error, 'Termin speichern');
    }
  }

  const newWhen = (item: Occurrence, to: MoveTo) => {
    const next = moved(item, to);
    const time = shortWhen(next, next.starts_on, today);
    return to.days ? `${dayLabel(next.starts_on, today)}, ${time}` : time;
  };

  async function move(o: Occurrence, to: MoveTo, scope: 'one' | 'all') {
    setMoving(null);
    try {
      const all = o.isSeries && scope === 'all' ? movedSeries(seriesInput(o.event), o.originalOn, to) : null;
      const undo = await moveEvent(db, ctx, o, to, all);
      if (!undo) return;
      notify.undo(t('calendar.moved', { title: o.title, when: newWhen(o, to) }), () => {
        undoMove(db, ctx, o.event.id, undo).catch((e: unknown) => showError(e, 'Verschieben zurücknehmen'));
      });
    } catch (error) {
      showError(error, 'Termin verschieben');
    }
  }

  /** Losgelassen: Einmaliges speichert sofort, bei Serien kommt erst die Frage */
  const dropped = (o: Occurrence, to: MoveTo) => {
    if (!isEventDay(moved(o, to).starts_on)) return;
    if (o.isSeries && !isDetached(o)) setMoving({ item: o, to, reset: false });
    else void move(o, to, 'one');
  };
  const movingAll = moving ? movedSeries(seriesInput(moving.item.event), moving.item.originalOn, moving.to) : null;

  const hasMoney = Boolean(finance?.entries.some(hasCalendarDay));
  /** Weder Termine noch Aufgaben, Finanzen oder Feiertage: Einladung zum ersten Termin statt leerer Agenda */
  const blank = !rows.events.length && !region && !visibleTasks?.open.some((task) => task.due_on) && !(visibleMoney && hasMoney) && !visibleDishes?.size;
  const viewProps: ViewProps = {
    rows,
    day,
    today,
    members: others ? data.members : [],
    onOpen: (o) => {
      setAsking(null);
      setOpen({ kind: 'details', eventId: o.event.id, day: o.originalOn });
    },
    onOpenDay: (d) => {
      setOpen(null);
      show('tag', d, true);
    },
    extras,
    onCreate: canWrite ? (on, hour) => create(newEventOn(today, on, hour)) : undefined,
  };
  const creatorName = item && others ? (item.event.created_by === userId ? t('calendar.detail.byMe') : nameLine(data.creators.get(item.event.created_by))) : null;

  return (
    <>
      {/* Weniger Rand als andere Seiten: Der Platz gehört dem Kalender (useRoom rechnet mit diesem unteren Rand) */}
      <div data-calendar className="-mt-3 -mb-8 flex flex-col gap-2 pc:-mt-5 pc:-mb-6">
        <CalendarHeader
          view={view}
          day={day}
          today={today}
          arrows={span}
          zoom={zoom}
          onView={(next) => show(next, day)}
          onJump={() => setJumping(true)}
          onShift={(step) => span && show(view, shift(span, day, step))}
          onToday={() => show(view, today)}
          onCreate={canWrite ? () => create(newEvent(today, new Date(), day)) : undefined}
          // Im Jahr stehen keine Aufgaben, sonst wäre fast jeder Tag markiert
          tasks={
            tasksAvailable && view !== 'jahr'
              ? {
                  shown: tasksOn,
                  onToggle: () => {
                    setTasksOn(!tasksOn);
                    rememberTasks(!tasksOn);
                  },
                }
              : null
          }
          money={
            moneyAvailable && hasMoney && view !== 'jahr'
              ? {
                  shown: moneyOn,
                  onToggle: () => {
                    setMoneyOn(!moneyOn);
                    rememberMoney(!moneyOn);
                  },
                }
              : null
          }
          dishes={
            dishesAvailable && dishLines?.size && view !== 'jahr'
              ? {
                  shown: dishesOn,
                  onToggle: () => {
                    setDishesOn(!dishesOn);
                    rememberDishes(!dishesOn);
                  },
                }
              : null
          }
          members={others ? data.members : []}
          person={person}
          onPerson={setPersonId}
        />
        {!canWrite ? <ReadOnlyNotice householdName={households.find((h) => h.id === householdId)?.name ?? ''} /> : null}

        <MoveZone
          zoneRef={stage}
          enabled={canWrite}
          today={today}
          find={(key) => {
            const cut = key.lastIndexOf(':');
            return findOccurrence(rows, key.slice(0, cut), key.slice(cut + 1));
          }}
          onMove={dropped}
          className="flex flex-col gap-2"
        >
          {view === 'woche' ? (
            <GestureZone start={periodOf('woche', day).from} swipe={swipe('woche')} pinch={null}>
              <WeekStrip {...viewProps} onSelect={(d) => show('woche', d)} />
            </GestureZone>
          ) : null}
          <GestureZone key={view} start={inner ? periodOf(inner, day).from : day} span={inner ?? undefined} swipe={swipe(inner)} pinch={pinch} className="min-h-[50dvh]">
            {hasGrid ? <DayView {...viewProps} hourPx={hourPx} anchor={anchor} inWeek={view === 'woche'} /> : null}
            {view === 'monat' ? (
              <MonthView
                {...viewProps}
                level={level}
                onLevel={setLevel}
                onSelect={(d) => show('monat', d)}
                onPeek={(d) => {
                  if (!isEventDay(d)) return;
                  show('monat', d);
                  setOpen({ kind: 'day', eventId: null, day: d });
                }}
              />
            ) : null}
            {view === 'jahr' ? (
              <YearView
                {...viewProps}
                onOpenMonth={(first, from) => {
                  const area = stage.current?.getBoundingClientRect();
                  const box = from.getBoundingClientRect();
                  if (area) cameFrom.current = { x: box.x + box.width / 2 - area.x, y: box.y + box.height / 2 - area.y };
                  // Immer der ganze Monat, auch wenn zuletzt nur eine Woche offen war
                  if (level === 0) setLevel(lastMonthLevel() ?? defaultMonthLevel(isApp));
                  show('monat', first.slice(0, 7) === today.slice(0, 7) ? today : first, true);
                  window.scrollTo(0, 0);
                }}
              />
            ) : null}
            {view === 'agenda' && !blank ? <AgendaView {...viewProps} from={agendaRange.from} to={agendaRange.to} onExtend={(range) => setStretched({ day, ...range })} /> : null}
            {view === 'agenda' && blank ? (
              <EmptyState
                icon={Calendar}
                accent="calendar"
                title={t('calendar.first.title')}
                text={canWrite ? t('calendar.first.text') : t('guest.emptyText')}
              />
            ) : null}
          </GestureZone>
        </MoveZone>
      </div>

      <JumpDialog
        open={jumping}
        day={day}
        today={today}
        onClose={() => setJumping(false)}
        onJump={(d) => {
          setJumping(false);
          show(view, d);
        }}
      />

      <Sheet
        open={shown !== null}
        onOpenChange={(next) => {
          if (!next) setOpen(null);
        }}
      >
        <SheetContent
          side="bottom"
          // Nicht gleich ins Titelfeld springen: sonst verdeckt auf dem Handy die Tastatur das Blatt
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            (event.currentTarget as HTMLElement | null)?.focus();
          }}
          className="mx-auto max-h-[92dvh] w-full max-w-lg overflow-y-auto sm:rounded-b-none"
        >
          {shown?.kind === 'day' && peek ? <PeekedDay {...viewProps} day={peek} /> : null}
          {shown?.kind === 'details' && item ? (
            <EventDetails
              item={item}
              today={today}
              members={others ? data.members : []}
              creator={creatorName}
              cancelled={item.isSeries ? cancelledDays(rows, item.event).filter((day) => day >= today) : []}
              readOnly={!canWrite}
              onEdit={() => (item.isSeries ? setAsking('edit') : edit(item, 'all'))}
              onDelete={() => (item.isSeries ? setAsking('delete') : void remove(item, 'all'))}
              onReset={() => {
                resetDay(db, ctx, item.event.id, item.originalOn).catch((e: unknown) => showError(e, 'Termin zurücksetzen'));
              }}
              onRestore={(day) => {
                restoreDay(db, ctx, item.event.id, day).catch((e: unknown) => showError(e, 'Termin wieder eintragen'));
              }}
            />
          ) : null}
          {shown?.kind === 'form' ? (
            <EventForm
              key={`${shown.eventId ?? 'new'}:${shown.mode}:${shown.day}`}
              start={shown.start}
              mode={shown.mode}
              members={data.members}
              shared={others}
              mayMakePrivate={editing ? canMakePrivate(editing, userId) : open?.eventId === null}
              resetsDays={editing ? hasSingleChanges(rows, editing) : false}
              onSave={save}
            />
          ) : null}
        </SheetContent>
      </Sheet>

      <ScopeDialog
        action={item ? asking : null}
        title={item?.title ?? ''}
        onClose={() => setAsking(null)}
        onChoose={(scope) => {
          setAsking(null);
          if (!item) return;
          if (asking === 'delete') void remove(item, scope);
          else edit(item, scope);
        }}
      />
      <ScopeDialog
        action={moving && !moving.reset ? 'move' : null}
        title={moving?.item.title ?? ''}
        text={moving ? t(movingAll ? 'calendar.move.text' : 'calendar.move.onlyOne', { title: moving.item.title, when: newWhen(moving.item, moving.to) }) : undefined}
        onlyOne={!movingAll}
        onClose={() => setMoving(null)}
        onChoose={(scope) => {
          if (!moving) return;
          // Ein anderer Tag ändert den Rhythmus: Einzeln Geändertes fiele weg, also vorher fragen
          if (scope === 'all' && moving.to.days && hasSingleChanges(rows, moving.item.event)) setMoving({ ...moving, reset: true });
          else void move(moving.item, moving.to, scope);
        }}
      />
      <ConfirmDialog
        open={Boolean(moving?.reset)}
        onOpenChange={(next) => !next && setMoving(null)}
        title={t('calendar.reset.title')}
        description={t('calendar.reset.text')}
        confirmLabel={t('calendar.reset.confirm')}
        onConfirm={() => moving && void move(moving.item, moving.to, 'all')}
      />
    </>
  );
}

/** Termine und Aufgaben eines Tages im Blatt */
function PeekedDay(props: ViewProps) {
  const { rows, day, extras } = props;
  const items = useDays(rows, day, day).get(day) ?? [];
  return (
    <div className="flex flex-col gap-2 px-4 pt-4 pb-[calc(env(safe-area-inset-bottom)+16px)]">
      <SheetHeader className="p-0">
        <SheetTitle className="sr-only">{fullDay(day)}</SheetTitle>
      </SheetHeader>
      <DayBlock {...props} headClassName="pr-10" items={items} tasks={extras.tasksIn(day, day).get(day) ?? NO_TASKS} />
    </div>
  );
}

const nameLine = (name: string | undefined) => (name ? t('calendar.detail.by', { name }) : null);
