import { t } from '@/shared/i18n';
import { dayLabel } from '@/shared/lib/days';
import { describeRecurrence, parseRecurrence } from '@/shared/recurrence/recurrence';
import type { SearchEntry, SearchProvider } from '@/shared/search/types';
import { shortWhen } from './components/describe';
import { calendarRows, findOccurrence, lastShownDay, nearestOccurrence, type DayContent, type Occurrence } from './data/occurrences';
import type { ChangeRow, EventRow } from './data/tables';

type Found = { entry: SearchEntry; day: string };

/** Termine: Kommendes zuerst, dann Vergangenes. Eine Serie steht einmal da, dazu Tage mit eigenem Text. */
export const search: SearchProvider = async ({ db, userId, householdId, personal, today }) => {
  const rowsOf = (table: string) => db.rows(table).where('household_id').equals(householdId).toArray();
  const [events, changes] = await Promise.all([rowsOf('calendar_events'), rowsOf('calendar_event_changes')]);
  const rows = calendarRows(events as EventRow[], changes as ChangeRow[], userId);

  const found = (id: string, o: Occurrence, text: Pick<DayContent, 'title' | 'location' | 'notes'>, series: boolean): Found => {
    const rule = series ? parseRecurrence(o.event.recurrence) : null;
    return {
      day: o.starts_on,
      entry: {
        id,
        title: text.title,
        detail: [`${dayLabel(o.starts_on, today)}, ${shortWhen(o, o.starts_on, today)}`, rule ? describeRecurrence(rule) : null, text.location]
          .filter(Boolean)
          .join(', '),
        fields: [
          ...(text.location ? [{ text: text.location, shown: true }] : []),
          ...(text.notes ? [{ label: t('search.note'), text: text.notes }] : []),
        ],
        isPrivate: !personal && o.event.visibility === 'private',
        late: lastShownDay(o) < today,
        // Dahinter steht der Monat, in dem er liegt. `tag` ist der Tag der Serie, auch wenn der Termin verschoben wurde
        to: `/kalender?ansicht=monat&datum=${o.starts_on}&termin=${o.event.id}&tag=${o.originalOn}`,
      },
    };
  };

  const sameText = (o: Occurrence) => o.title === o.event.title && o.location === o.event.location && o.notes === o.event.notes;
  const result: Found[] = [];
  for (const event of rows.events) {
    // Tage mit eigenem Text sind eigene Treffer: Der Treffer der Serie soll öffnen, was er nennt
    const nearest = nearestOccurrence(rows, event, today, sameText) ?? nearestOccurrence(rows, event, today);
    // Alle Tage abgesagt: Es gibt nichts zu öffnen
    if (nearest) result.push(found(event.id, nearest, event, Boolean(event.recurrence)));
    if (!event.recurrence) continue;
    for (const change of rows.changes.get(event.id) ?? []) {
      const own = change.cancelled ? undefined : findOccurrence(rows, event.id, change.original_on);
      if (!own || sameText(own)) continue;
      result.push(found(own.key, own, own, false));
    }
  }
  const byDay = (a: Found, b: Found) => a.day.localeCompare(b.day);
  return [
    ...result.filter((f) => !f.entry.late).sort(byDay),
    ...result.filter((f) => f.entry.late).sort((a, b) => byDay(b, a)),
  ].map((f) => f.entry);
};
