import { calendarRows, todaysEvents } from '@/modules/calendar/data/occurrences';
import type { ChangeRow, EventRow } from '@/modules/calendar/data/tables';
import { dutyOn } from '@/modules/tasks/data/duty';
import type { CategoryRow, CompletionRow, DutyRow, TaskRow } from '@/modules/tasks/data/tables';
import { assignableMembers, inTab, openTasks, tileTasks, toTaskViews } from '@/modules/tasks/data/views';
import type { HouseholdMember } from '@/shared/household/households';
import { mondayOf } from '@/shared/lib/days';

/**
 * Täglicher Überblick (Block H, docs/VISION.md 6.12). Läuft in der Serverfunktion homebase-push, rechnet aber mit denselben Regeln wie die
 * App: Diese Datei wird mit allem, was sie braucht, nach supabase/functions/homebase-push/day.js gepackt (day.test.ts, `vitest run -u`).
 * Deshalb hier keine Datenbank, keine Oberfläche und keine Texte aus de.ts.
 */

/** Ein Haushalt, wie ihn homebase.push_read liefert (0028): nur die nötigen Spalten, schon nach den Rechten der Person gefiltert */
export type HouseholdDay = {
  members: Pick<HouseholdMember, 'id' | 'role' | 'isMe'>[];
  events: EventRow[];
  changes: ChangeRow[];
  tasks: TaskRow[];
  completions: CompletionRow[];
  categories: CategoryRow[];
  duty: DutyRow | null;
  dishes: string[];
  stock: { name: string; expires_on: string }[];
  deadlines: { title: string; cancel_by: string }[];
};

type Area = { kind: string; sign: string; count: string; items: string[] };

const LINES_MAX = 4;
/** So viel passt auf dem Handy in eine Zeile */
const LINE_MAX = 36;
const ITEM_MAX = 80;

const many = (count: number, one: string, more: string) => `${count} ${count === 1 ? one : more}`;
export const shortDay = (day: string) => `${Number(day.slice(8))}.${Number(day.slice(5, 7))}.`;

/** Was heute ansteht, immer in derselben Reihenfolge; leere Bereiche fehlen */
function areas(households: readonly HouseholdDay[], userId: string, day: string): Area[] {
  const events = todaysEvents(calendarRows(households.flatMap((h) => h.events), households.flatMap((h) => h.changes), userId), day);
  let onDuty = false;
  const open = households.flatMap((h) => {
    const members = h.members.map((m): HouseholdMember => ({ ...m, former: false, name: null, nameMissing: false }));
    const active = new Set(assignableMembers(members).map((m) => m.id));
    const person = dutyOn(h.duty, day, active);
    onDuty ||= members.some((m) => m.isMe && m.id === person);
    return openTasks(toTaskViews(h.tasks, h.completions, members, userId, h.categories, { duty: h.duty, today: day }));
  });
  const todos = tileTasks(inTab(open, 'todos'), day);
  const chores = tileTasks(inTab(open, 'putzplan'), day);
  // Nur am Montag: Wer neu dran ist, soll es einmal erfahren
  const duty = onDuty && mondayOf(day) === day;
  const dishes = households.flatMap((h) => h.dishes);
  const stock = households.flatMap((h) => h.stock).sort((a, b) => a.expires_on.localeCompare(b.expires_on));
  const deadlines = households.flatMap((h) => h.deadlines).sort((a, b) => a.cancel_by.localeCompare(b.cancel_by));
  return [
    {
      kind: 'calendar',
      sign: '📅',
      count: many(events.length, 'Termin', 'Termine'),
      items: events.map((e) => (e.start_time && e.starts_on === day ? `${e.start_time.replace(/^0/, '')} ${e.title}` : e.title)),
    },
    { kind: 'tasks', sign: '✅', count: many(todos.length, 'Aufgabe', 'Aufgaben'), items: todos.map((task) => task.title) },
    {
      kind: 'cleaning',
      sign: '🧹',
      count: chores.length ? many(chores.length, 'Putzaufgabe', 'Putzaufgaben') : 'Wochendienst',
      items: [...(duty ? ['Du hast Wochendienst'] : []), ...chores.map((task) => task.title)],
    },
    { kind: 'recipes', sign: '🍝', count: many(dishes.length, 'Gericht', 'Gerichte'), items: dishes },
    {
      kind: 'pantry',
      sign: '⏳',
      count: many(stock.length, 'läuft ab', 'laufen ab'),
      items: stock.map((s) => `${s.name} (${s.expires_on === day ? 'heute' : `bis ${shortDay(s.expires_on)}`})`),
    },
    {
      kind: 'finance',
      sign: '📄',
      count: many(deadlines.length, 'Kündigungsfrist', 'Kündigungsfristen'),
      items: deadlines.map((d) => `${d.title} (bis ${shortDay(d.cancel_by)})`),
    },
  ].filter((a) => a.items.length > 0);
}

/** So viele Einträge, wie in eine Zeile passen (mindestens einer), der Rest als „+2 weitere“ */
export function line({ sign, items }: Pick<Area, 'sign' | 'items'>): string {
  const texts = items.map((text) => (text.length > ITEM_MAX ? `${text.slice(0, ITEM_MAX - 1)}…` : text));
  let shown = 1;
  const build = (n: number) => texts.slice(0, n).join(', ') + (n < texts.length ? ` +${texts.length - n} weitere` : '');
  while (shown < texts.length && build(shown + 1).length <= LINE_MAX) shown++;
  return `${sign} ${build(shown)}`;
}

export type Message = { title: string; body: string };

// Gehört zum selben Paket der Serverfunktion
export { newsMessage, reminders } from './now';

/** Text der Meldung; null = heute ist nichts los. `muted`: abgeschaltete Bereiche */
export function dayMessage(households: readonly HouseholdDay[], userId: string, day: string, muted: readonly string[], detailed: boolean): Message | null {
  const list = areas(households, userId, day).filter((a) => !muted.includes(a.kind));
  if (!list.length) return null;
  const title = `Dein Tag: ${list.slice(0, 2).map((a) => a.count).join(' · ')}`;
  if (!detailed) return { title, body: '' };
  // Mehr als vier Bereiche: Die übrigen stehen mit Zeichen und Anzahl am Ende der vierten Zeile, nichts fehlt still
  const rest = list.slice(LINES_MAX).map((a) => ` · ${a.sign} ${a.items.length}`).join('');
  return { title, body: list.slice(0, LINES_MAX).map(line).join('\n') + rest };
}
