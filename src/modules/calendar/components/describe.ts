import type { HouseholdMember } from '@/shared/household/households';
import { LOCALE, t } from '@/shared/i18n';
import { dayLabel, toDate } from '@/shared/lib/days';
import { lastShownDay, type DayContent } from '../data/occurrences';
import { shownReminder, type Reminder } from '../data/reminder';

type When = Pick<DayContent, 'starts_on' | 'start_time' | 'ends_on' | 'end_time'>;

/** Kurz für Agenda und Kachel. `day` = der Tag, unter dem der Termin gerade steht. */
export function shortWhen(item: When, day: string, today: string): string {
  const end = lastShownDay(item) > day ? dayLabel(item.ends_on, today) : null;
  // Läuft schon seit einem früheren Tag
  if (item.starts_on < day) {
    if (end) return t('calendar.until', { day: dayLabel(lastShownDay(item), today) });
    return item.end_time ? t('calendar.until', { day: t('calendar.time', { time: item.end_time }) }) : t('calendar.since', { day: dayLabel(item.starts_on, today) });
  }
  if (!item.start_time) return end ? t('calendar.until', { day: end }) : t('calendar.allDay');
  if (end) {
    const until = item.end_time ? t('calendar.untilTime', { day: end, time: item.end_time }) : t('calendar.until', { day: end });
    return `${t('calendar.time', { time: item.start_time })} ${until}`;
  }
  return item.end_time && item.end_time !== item.start_time
    ? t('calendar.timeRange', { from: item.start_time, to: item.end_time })
    : t('calendar.time', { time: item.start_time });
}

/** „Heute, 18:00 Uhr“, „Morgen, ganztägig“ */
export function when(day: string, item: When, today: string): string {
  const text = shortWhen(item, day, today);
  return `${dayLabel(day, today)}, ${text.charAt(0).toLowerCase()}${text.slice(1)}`;
}

const fullDayFormat = new Intl.DateTimeFormat(LOCALE, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

/** „Donnerstag, 24. Dezember 2026“ */
export function fullDay(day: string): string {
  return fullDayFormat.format(toDate(day));
}

/** Ausführlich für die Detailansicht, je Zeile ein Eintrag */
export function longWhen(item: When): string[] {
  const at = (day: string, time: string | null) => (time ? t('calendar.dayTime', { day: fullDay(day), time }) : fullDay(day));
  if (item.starts_on !== item.ends_on) return [at(item.starts_on, item.start_time), t('calendar.until', { day: at(item.ends_on, item.end_time) })];
  return [fullDay(item.starts_on), shortWhen(item, item.starts_on, item.starts_on)];
}

/** „1 Stunde vorher“, ganztägig „Am Vortag um 18:00“ */
export function reminderText(minutes: Reminder, allDay: boolean): string {
  const shown = shownReminder(minutes, allDay);
  return t(allDay ? (shown === 1440 ? 'calendar.reminder.dayBefore' : 'calendar.reminder.sameDay') : `calendar.reminder.${shown}`);
}

export const memberName = (m: HouseholdMember) =>
  m.isMe ? t('members.youSuffix', { name: m.name ?? t('members.unnamed') }) : (m.name ?? t('members.unnamed'));

/** Namen der Teilnehmer; wer nicht mehr im Haushalt ist, fällt weg */
export function participantNames(ids: readonly string[], members: readonly HouseholdMember[]): string[] {
  return members.filter((m) => ids.includes(m.id)).map((m) => (m.isMe ? t('calendar.you') : (m.name ?? t('members.unnamed'))));
}
