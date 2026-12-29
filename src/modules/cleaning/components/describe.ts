import { cleaningWeek, type TaskView } from '@/modules/tasks/api';
import type { HouseholdMember } from '@/shared/household/households';
import { t } from '@/shared/i18n';

export const memberName = (m: HouseholdMember) => m.name ?? t('members.unnamed');

/** „Du bist dran“ oder „Kim ist dran“; null = Wochendienst aus */
export function dutyLine(onDuty: HouseholdMember | null): string | null {
  if (!onDuty) return null;
  return onDuty.isMe ? t('cleaning.duty.me') : t('cleaning.duty.other', { name: memberName(onDuty) });
}

/** Nach dieser Woche: meins und was niemandem zugeteilt ist, Undatiertes zuletzt */
export function laterChores(chores: readonly TaskView[], today: string): TaskView[] {
  const { overdue, rest } = cleaningWeek(chores, today);
  const week = new Set([...overdue, ...rest]);
  return chores
    .filter((task) => !week.has(task) && (task.mine || !task.assignee))
    .sort((a, b) => (a.due_on ?? '9999').localeCompare(b.due_on ?? '9999') || a.title.localeCompare(b.title, 'de'));
}
