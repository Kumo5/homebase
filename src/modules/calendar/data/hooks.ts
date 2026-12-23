import { useMemo } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { householdMembers, type HouseholdMember } from '@/shared/household/households';
import { t } from '@/shared/i18n';
import { useData } from '@/shared/sync/DataProvider';
import { calendarRows, type CalendarRows } from './occurrences';
import type { ChangeRow, EventRow } from './tables';

export type CalendarData = {
  rows: CalendarRows;
  /** alle, die gerade dabei sind (auch Gäste, ohne Ausgetretene) */
  members: HouseholdMember[];
  /** Konto → Anzeigename (für „Angelegt von“) */
  creators: Map<string, string>;
};

/** Alles für Seite und Kachel, live und nur aus dem aktiven Haushalt (docs/VISION.md 1a) */
export function useCalendar(): CalendarData | undefined {
  const { db, userId, householdId } = useData();
  const raw = useLiveQuery(async () => {
    const inHousehold = (table: string) => db.rows(table).where('household_id').equals(householdId).toArray();
    const [events, changes, memberships, members] = await Promise.all([
      inHousehold('calendar_events'),
      inHousehold('calendar_event_changes'),
      inHousehold('household_members'),
      householdMembers(db, householdId, userId),
    ]);
    return { householdId, events: events as EventRow[], changes: changes as ChangeRow[], memberships, members };
  }, [db, userId, householdId]);

  return useMemo(() => {
    // Beim Haushaltswechsel liefert die Abfrage kurz noch den alten Stand: nichts davon zeigen
    if (!raw || raw.householdId !== householdId) return undefined;
    const creators = new Map<string, string>();
    for (const m of raw.memberships) {
      const name = typeof m.display_name === 'string' ? m.display_name.trim() : '';
      if (typeof m.user_id === 'string') creators.set(m.user_id, name || t('members.unnamed'));
    }
    return {
      rows: calendarRows(raw.events, raw.changes, userId),
      members: raw.members.filter((m) => !m.former),
      creators,
    };
  }, [raw, householdId, userId]);
}
