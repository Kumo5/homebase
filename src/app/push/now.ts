import { eventMatches } from '@/modules/calendar/data/filter';
import { calendarRows, occurrencesIn } from '@/modules/calendar/data/occurrences';
import { remindAt } from '@/modules/calendar/data/reminder';
import type { ChangeRow, EventRow } from '@/modules/calendar/data/tables';
import type { HouseholdMember } from '@/shared/household/households';
import { addDays, daysBetween } from '@/shared/lib/days';
import { line, shortDay, type Message } from './day';

/**
 * Termin-Erinnerungen und Neues aus dem Haushalt (Block H, Schritt 2, docs/VISION.md 6.12). Läuft wie day.ts in der Serverfunktion
 * homebase-push und wird mit ihr gepackt.
 */

/** Ein Haushalt, wie ihn homebase.push_read_now liefert (0029), schon nach den Rechten der Person gefiltert */
export type HouseholdNow = {
  household_id: string;
  name: string;
  members: Pick<HouseholdMember, 'id' | 'role' | 'isMe'>[];
  /** nur Termine mit Erinnerung */
  events: EventRow[];
  changes: ChangeRow[];
  news: News[];
};
type News = {
  kind: 'task' | 'event' | 'member';
  id: string;
  /** Tag der Serie, wenn es nur um diesen einen geht */
  day: string | null;
  moved: boolean;
  /** Titel, beim Beitritt der Name */
  title: string | null;
  starts_on: string | null;
  start_time: string | null;
  series: boolean;
  cleaning: boolean;
  by: string | null;
};

/** `page`: Adresse in der App. `tag`: Eine Meldung mit demselben ersetzt die vorige */
export type Note = Message & { page: string; tag: string };
export type Reminder = Note & { event_id: string; starts_at: string; /** Sekunden, die der Zustelldienst es versuchen soll */ ttl: number };

/** So spät darf eine Erinnerung noch kommen, falls ein Lauf ausfiel (wie push_reminder_due in 0029) */
const LATE_MINUTES = 30;
const SHORT_MAX = 80;

const clock = (time: string) => time.slice(0, 5).replace(/^0/, '');
const short = (text: string) => ([...text].length > SHORT_MAX ? `${[...text].slice(0, SHORT_MAX - 1).join('')}…` : text);
const inHousehold = (page: string, id: string) => `${page}${page.includes('?') ? '&' : '?'}haushalt=${id}`;

function minutesBetween(from: string, to: string): number {
  const ofDay = (at: string) => Number(at.slice(11, 13)) * 60 + Number(at.slice(14, 16));
  return daysBetween(from.slice(0, 10), to.slice(0, 10)) * 1440 + ofDay(to) - ofDay(from);
}

/** Alle Erinnerungen, die jetzt fällig sind. `now` in deutscher Uhrzeit, „2027-01-12T18:20“ */
export function reminders(households: readonly HouseholdNow[], userId: string, now: string, detailed: boolean): Reminder[] {
  const today = now.slice(0, 10);
  return households.flatMap((h) => {
    const active = new Set(h.members.filter((m) => m.role !== 'guest').map((m) => m.id));
    const me = h.members.find((m) => m.isMe);
    if (!me) return [];
    return occurrencesIn(calendarRows(h.events, h.changes, userId), addDays(today, -1), addDays(today, 1)).flatMap((o): Reminder[] => {
      const minutes = o.event.reminder_minutes;
      if (minutes == null || !eventMatches(o, me, active)) return [];
      const late = minutesBetween(remindAt(o, minutes), now);
      if (late < 0 || late >= LATE_MINUTES) return [];
      const at = o.start_time ? ` um ${clock(o.start_time)}` : '';
      const when = o.starts_on === today ? 'Heute' : o.starts_on === addDays(today, 1) ? 'Morgen' : shortDay(o.starts_on);
      return [
        {
          event_id: o.event.id,
          starts_at: `${o.starts_on}T${o.start_time ?? '00:00'}`,
          title: detailed ? `${short(o.title)}${at}` : `Termin ${when.toLowerCase()}${at}`,
          body: detailed ? [when, o.location && short(o.location)].filter(Boolean).join(', ') : '',
          page: inHousehold(`/kalender?termin=${o.event.id}&tag=${o.originalOn}`, h.household_id),
          tag: `termin-${o.key}`,
          // „In 10 Minuten“ hilft Stunden später niemandem mehr
          ttl: o.start_time && minutes < 1440 ? 3600 : 6 * 3600,
        },
      ];
    });
  });
}

const groupOf = (n: News) => (n.kind === 'event' && n.moved ? 'moved' : n.kind);
const GROUPS = {
  task: { sign: '✅', one: 'Neue Aufgabe für dich', more: 'neue Aufgaben für dich', page: '/aufgaben' },
  event: { sign: '📅', one: 'Neuer Termin mit dir', more: 'neue Termine mit dir', page: '/kalender' },
  moved: { sign: '🕐', one: 'Termin verlegt', more: 'Termine verlegt', page: '/kalender' },
  member: { sign: '👋', one: 'Neu im Haushalt', more: 'neu im Haushalt', page: '/' },
} as const;

function newsText(n: News, household: string): string {
  if (n.kind === 'member') return `${n.title ?? 'Jemand'} ist jetzt in „${household}“`;
  if (n.kind === 'task' || !n.starts_on) return n.title ?? '';
  // Bei einer ganzen Serie sagt der erste Tag wenig: Er kann lange her sein
  const when = [n.series ? '' : shortDay(n.starts_on), n.start_time ? `${n.series ? '' : 'um '}${clock(n.start_time)}` : ''].filter(Boolean).join(' ');
  return when ? `${n.title} (${when})` : (n.title ?? '');
}

function pageOf(n: News): string {
  if (n.kind === 'task') return n.cleaning ? `/putzplan?ansicht=bereiche&aufgabe=${n.id}` : `/aufgaben?ansicht=alle&aufgabe=${n.id}`;
  if (n.kind === 'event') return `/kalender?termin=${n.id}${n.day || n.starts_on ? `&tag=${n.day ?? n.starts_on}` : ''}`;
  return GROUPS.member.page;
}

/** Eine Meldung für alles Neue; null = nichts davon stimmt noch */
export function newsMessage(households: readonly HouseholdNow[], detailed: boolean): Omit<Note, 'tag'> | null {
  // Eine verlegte Serie nimmt ihre einzeln geänderten Tage mit: Das ist eine Neuigkeit, nicht viele
  const all = households.flatMap((h) => h.news.filter((n) => !n.day || !h.news.some((s) => s.id === n.id && !s.day)).map((n) => ({ n, household: h })));
  if (!all.length) return null;
  const groups = (Object.keys(GROUPS) as (keyof typeof GROUPS)[]).map((key) => ({ ...GROUPS[key], key, items: all.filter(({ n }) => groupOf(n) === key) })).filter((g) => g.items.length);
  const title = groups.map((g) => (g.items.length === 1 ? g.one : `${g.items.length} ${g.more}`)).join(' · ');
  const body = groups.map((g) => {
    const names = new Set(g.items.map(({ n }) => n.by));
    const by = g.key !== 'member' && names.size === 1 ? [...names][0] : null;
    const lead = [groups.length > 1 ? g.sign : '', by ? `${by}:` : ''].filter(Boolean).join(' ');
    return line({ sign: lead, items: g.items.map(({ n, household }) => newsText(n, household.name)) }).trim();
  });
  const where = new Set(all.map(({ household }) => household.household_id));
  const pages = new Set(groups.map((g) => g.page));
  const page = all.length === 1 ? pageOf(all[0]!.n) : pages.size === 1 ? [...pages][0]! : '/';
  return { title, body: detailed ? body.join('\n') : '', page: where.size === 1 ? inHousehold(page, [...where][0]!) : page };
}
