import { useEffect, useId, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { Calendar, Plus } from 'lucide-react';
import { reportError, toUserMessage } from '@/shared/errors/errors';
import { t } from '@/shared/i18n';
import { addDays, dayLabel, daysBetween } from '@/shared/lib/days';
import { useToday } from '@/shared/lib/useToday';
import { useData } from '@/shared/sync/DataProvider';
import { Button } from '@/shared/ui/button';
import { EmptyState } from '@/shared/ui/empty-state';
import { LoadingScreen } from '@/shared/ui/loading-screen';
import { notify } from '@/shared/ui/notify';
import { PageHeader } from '@/shared/ui/page-header';
import { ReadOnlyNotice } from '@/shared/ui/read-only-notice';
import { Sheet, SheetContent } from '@/shared/ui/sheet';
import { AgendaItem } from '../components/AgendaItem';
import { fullDay } from '../components/describe';
import { EventDetails } from '../components/EventDetails';
import { EventForm } from '../components/EventForm';
import { ScopeDialog } from '../components/ScopeDialog';
import { newEvent } from '../data/form';
import { useCalendar } from '../data/hooks';
import {
  agenda,
  cancelledDays,
  earlierStart,
  findOccurrence,
  hasSingleChanges,
  laterEnd,
  plannedDay,
  type AgendaDay,
  type Occurrence,
} from '../data/occurrences';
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

/** So weit reicht die Agenda beim Öffnen */
const AHEAD_DAYS = 92;
/** Nach dem Speichern dehnt sich die Agenda höchstens so weit aus; ein vertipptes Jahr soll nicht Tausende Tage zeigen */
const STRETCH_DAYS = 731;

type Open =
  | { kind: 'details'; eventId: string; day: string }
  | { kind: 'form'; mode: 'new' | 'single' | 'all' | 'one'; eventId: string | null; day: string; start: EventInput };

function showError(error: unknown, context: string) {
  reportError(error, context);
  notify.error(toUserMessage(error));
}

export default function CalendarPage() {
  const { householdId } = useData();
  // Beim Haushaltswechsel beginnt die Seite frisch (offenes Blatt, gezeigter Zeitraum)
  return <CalendarContent key={householdId} />;
}

function CalendarContent() {
  const { db, userId, householdId, households, canWrite } = useData();
  const ctx = { userId, householdId };
  const data = useCalendar();
  const today = useToday();
  const [params, setParams] = useSearchParams();
  const [since, setSince] = useState<string | null>(null);
  const [until, setUntil] = useState<string | null>(null);
  const [open, setOpen] = useState<Open | null>(null);
  const [asking, setAsking] = useState<'edit' | 'delete' | null>(null);

  const rows = data?.rows;
  const from = since ?? today;
  const horizon = addDays(today, AHEAD_DAYS);
  const to = until && until > horizon ? until : horizon;
  const days = useMemo(() => (rows ? agenda(rows, from, to) : []), [rows, from, to]);
  const nextEnd = useMemo(() => (rows ? laterEnd(rows, to) : null), [rows, to]);
  const nextStart = useMemo(() => (rows ? earlierStart(rows, from) : null), [rows, from]);

  const item = rows && open?.eventId ? findOccurrence(rows, open.eventId, open.day) : undefined;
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
    if (openId) setOpen({ kind: 'details', eventId: openId, day: openDay ?? '' });
    else if (canWrite) setOpen({ kind: 'form', mode: 'new', eventId: null, day: today, start: newEvent(today) });
    setParams({}, { replace: true });
  }, [rows, openId, openDay, wantsNew, canWrite, today, setParams]);

  if (!data || !rows) return <LoadingScreen label={t('module.calendar')} />;

  const others = data.members.some((m) => !m.isMe);
  const active = new Set(data.members.map((m) => m.id));
  const shown = vanished ? null : open;
  // Fürs Formular der Termin selbst: Auch wenn gerade der angetippte Tag abgesagt wird, soll die Warnung kommen
  const editing = open?.eventId ? rows.events.find((e) => e.id === open.eventId) : undefined;

  const create = () => setOpen({ kind: 'form', mode: 'new', eventId: null, day: today, start: newEvent(today) });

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
      // Weiter weg als gezeigt? Dann die Agenda so weit ausdehnen, sonst wirkt der Termin verschwunden
      const later = input.starts_on > to;
      const earlier = !input.recurrence && input.ends_on < from;
      if ((later || earlier) && Math.abs(daysBetween(today, input.starts_on)) > STRETCH_DAYS) {
        notify.important(t('calendar.savedFar', { title: input.title.trim(), day: fullDay(input.starts_on) }));
      } else if (later) setUntil(input.starts_on);
      else if (earlier) setSince(input.starts_on);
      setOpen(null);
    } catch (error) {
      showError(error, 'Termin speichern');
    }
  }

  const creatorName = item && others ? (item.event.created_by === userId ? t('calendar.detail.byMe') : nameLine(data.creators.get(item.event.created_by))) : null;

  return (
    <>
      <PageHeader
        title={t('module.calendar')}
        actions={
          canWrite ? (
            <Button onClick={create}>
              <Plus />
              {t('calendar.new')}
            </Button>
          ) : undefined
        }
      />
      <div className="flex max-w-3xl flex-col gap-4">
        {!canWrite ? <ReadOnlyNotice householdName={households.find((h) => h.id === householdId)?.name ?? ''} /> : null}

        {rows.events.length ? (
          <>
            {nextStart ? (
              <Button variant="ghost" className="self-start text-muted-foreground" onClick={() => setSince(nextStart)}>
                {t('calendar.earlier')}
              </Button>
            ) : null}
            {days.map((entry) => (
              <DaySection
                key={entry.day}
                entry={entry}
                today={today}
                render={(o) => (
                  <AgendaItem
                    key={o.key}
                    item={o}
                    day={entry.day}
                    today={today}
                    members={others ? data.members : []}
                    onOpen={() => setOpen({ kind: 'details', eventId: o.event.id, day: o.originalOn })}
                  />
                )}
              />
            ))}
            {days.length ? null : <p className="rounded-xl bg-muted px-4 py-3 text-muted-foreground">{t('calendar.empty')}</p>}
            {nextEnd ? (
              <Button variant="outline" className="self-start" onClick={() => setUntil(nextEnd)}>
                {t('calendar.later')}
              </Button>
            ) : null}
          </>
        ) : (
          <EmptyState
            icon={Calendar}
            accent="calendar"
            title={t('calendar.first.title')}
            text={canWrite ? t('calendar.first.text') : t('guest.emptyText')}
          />
        )}
      </div>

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
    </>
  );
}

const nameLine = (name: string | undefined) => (name ? t('calendar.detail.by', { name }) : null);

function DaySection({ entry, today, render }: { entry: AgendaDay; today: string; render: (item: Occurrence) => React.ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="flex flex-col gap-2">
      <h2 id={id} className="px-1 text-sm font-semibold text-muted-foreground">
        {dayLabel(entry.day, today)}
      </h2>
      <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">{entry.items.map(render)}</ul>
    </section>
  );
}
