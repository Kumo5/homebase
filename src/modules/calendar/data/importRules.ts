import { nameKey } from '@/shared/catalog/names';
import { formatShortDate } from '@/shared/i18n/format';
import { text, textOrNull } from '@/shared/import/read';
import type { FileRow, ImportRules, ReadContext } from '@/shared/import/types';
import { toDate } from '@/shared/lib/days';
import { changeId } from './occurrences';
import { EVENT_LOCATION_MAX, EVENT_NOTES_MAX, EVENT_TITLE_MAX, isEventDay } from './tables';

const details = (row: FileRow, ctx: ReadContext, visibility: unknown) => ({
  starts_on: row.starts_on ?? null,
  start_time: row.start_time ?? null,
  ends_on: row.ends_on ?? null,
  end_time: row.end_time ?? null,
  location: textOrNull(row.location, EVENT_LOCATION_MAX),
  notes: textOrNull(row.notes, EVENT_NOTES_MAX),
  color: row.color,
  // Nur wer im Ziel dabei ist
  participants: visibility === 'private' || !Array.isArray(row.participants) ? [] : [...new Set(row.participants.flatMap((id) => ctx.member(id) ?? []))],
  visibility,
});

export const importRules: ImportRules = {
  calendar_events: {
    area: 'module.calendar',
    one: 'import.table.event',
    many: 'import.table.events',
    read: (row, ctx) => ({
      title: text(row.title, EVENT_TITLE_MAX),
      ...details(row, ctx, row.visibility),
      recurrence: row.recurrence ?? null,
      reminder_minutes: row.reminder_minutes ?? null,
      moved_to_private: false,
    }),
    title: ({ title, starts_on }) => (isEventDay(starts_on) ? `${title}, ${formatShortDate(toDate(starts_on))}` : String(title)),
    // Gleicher Titel zur selben Zeit: steht vermutlich schon im Kalender (Entscheidung C)
    alike: (row) => `${nameKey(String(row.title))}|${row.starts_on}|${String(row.start_time ?? '').slice(0, 5)}`,
  },
  calendar_event_changes: {
    area: 'module.calendar',
    one: 'import.table.event',
    many: 'import.table.events',
    follows: 'event_id',
    onlyWithParent: true,
    read: (row, ctx) => ({
      event_id: row.event_id,
      original_on: row.original_on,
      cancelled: row.cancelled === true,
      title: textOrNull(row.title, EVENT_TITLE_MAX),
      ...details(row, ctx, ctx.find('calendar_events', row.event_id)?.visibility),
    }),
    fixedId: (refs) => changeId(String(refs.event_id), String(refs.original_on)),
  },
};
