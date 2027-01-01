import { addDays } from '@/shared/lib/days';
import type { DayContent } from './occurrences';

/** Auswahl „Erinnerung“ in Minuten vor dem Beginn (0029). Bei ganztägigen Terminen bleiben zwei: am Vortag um 18 Uhr (1440), sonst am selben Tag um 8 Uhr */
export const REMINDERS = [0, 10, 60, 1440] as const;
export type Reminder = (typeof REMINDERS)[number];

/** Bei ganztägigen Terminen sind 0, 10 und 60 dasselbe (am selben Tag um 8 Uhr) */
export const shownReminder = (minutes: Reminder, allDay: boolean): Reminder => (allDay && minutes !== 1440 ? 0 : minutes);

/** Wann erinnert wird, „2027-01-12T18:20“ in deutscher Uhrzeit. Dieselbe Regel wie homebase_private.push_remind_at (0029) */
export function remindAt({ starts_on, start_time }: Pick<DayContent, 'starts_on' | 'start_time'>, minutes: number): string {
  if (!start_time) return minutes === 1440 ? `${addDays(starts_on, -1)}T18:00` : `${starts_on}T08:00`;
  const total = Number(start_time.slice(0, 2)) * 60 + Number(start_time.slice(3, 5)) - minutes;
  const ofDay = ((total % 1440) + 1440) % 1440;
  return `${addDays(starts_on, Math.floor(total / 1440))}T${String(Math.floor(ofDay / 60)).padStart(2, '0')}:${String(ofDay % 60).padStart(2, '0')}`;
}
