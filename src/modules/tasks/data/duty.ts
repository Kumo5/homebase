import { startOfISOWeek } from 'date-fns';
import type { HomebaseDB } from '@/shared/db/database';
import { createRow, updateRow } from '@/shared/db/repository';
import { AppError } from '@/shared/errors/errors';
import { t } from '@/shared/i18n';
import { addDays, daysBetween, toDate, toDay } from '@/shared/lib/days';
import { nextInRotation, type ActiveMembers } from './due';
import type { TaskContext } from './repository';
import { ROTATION_MAX, type DutyRow } from './tables';

/**
 * Wochendienst (0025, docs/VISION.md 6.9): Eine Person ist von Montag bis Sonntag für die Putzaufgaben da, bei denen niemand eingetragen ist.
 * Wer das ist, wird nur gerechnet und nie in die Aufgaben geschrieben: Ausschalten stellt alles wieder her.
 */

/** Montag der Woche, in der `day` liegt */
export function mondayOf(day: string): string {
  return toDay(startOfISOWeek(toDate(day)));
}

/**
 * Wer hat an `day` Dienst? Gezählt wird in Kalenderwochen ab `starts_on` durch die gespeicherte Reihenfolge. Ist die Person nicht (mehr) dabei
 * oder Gast, springt die nächste ein; die Wochen der anderen verschieben sich dadurch nicht. null = aus oder niemand da.
 */
export function dutyOn(duty: DutyRow | null | undefined, day: string, active: ActiveMembers): string | null {
  if (!duty || !duty.active || duty.deleted_at || !duty.members.length) return null;
  const weeks = daysBetween(duty.starts_on, mondayOf(day)) / 7;
  const size = duty.members.length;
  const person = duty.members[((weeks % size) + size) % size]!;
  return active.has(person) ? person : nextInRotation(duty.members, person, active);
}

export type DutyInput = { active: boolean; members: string[]; /** wer in der Woche von `today` dran ist */ now: string };

/**
 * Wochendienst speichern, je Haushalt eine Zeile (ID = Haushalt): Richten ihn zwei Geräte offline ein, gilt die neuere Fassung.
 * Wurden gegenüber `base` (dem Gespeicherten, wie das Blatt es zeigte) weder Reihenfolge noch Person geändert, bleibt die Wochenzählung samt
 * Ausgetretenen, wie sie ist. `base` null = das Blatt zeigte nur einen Vorschlag: Dann gilt, was dort steht.
 */
export async function saveDuty(db: HomebaseDB, ctx: TaskContext, input: DutyInput, base: DutyInput | null, today: string, now = new Date()): Promise<void> {
  const members = [...new Set(input.members)];
  const place = members.indexOf(input.now);
  if (members.length < 2 || members.length > ROTATION_MAX || place < 0) throw new AppError('validation.required');
  const row = (await db.rows('cleaning_duty').get(ctx.householdId)) as DutyRow | undefined;
  const same = row && base && input.now === base.now && members.join() === base.members.join();
  const data = {
    active: input.active,
    ...(same ? {} : { members, starts_on: addDays(mondayOf(today), -7 * place) }),
  };
  if (row) await updateRow(db, 'cleaning_duty', ctx.householdId, { ...data, deleted_at: null }, now);
  else await createRow(db, 'cleaning_duty', { id: ctx.householdId, ...data }, ctx, now);
}

/** „Du bist dran, noch 2 offen“; ohne eigenen Dienst nur „Noch 2 offen“ */
export function dutyText(onDuty: { isMe: boolean } | null, count: number): string {
  return t(onDuty?.isMe ? 'cleaning.leftDuty' : 'cleaning.left', { count });
}
