import type { Layout } from '@/shared/modules/layout';
import { addDays, isDay, localToday } from '@/shared/lib/days';

/**
 * Monatliche Erinnerung an den Export (Startseite). Im eigenen Profil steht nur der Tag, ab dem sie wieder erscheint;
 * „never“ = abgeschaltet. Ohne Eintrag zählt der Tag, an dem das Konto entstanden ist.
 */
export const EVERY_DAYS = 30;
export const LATER_DAYS = 7;
export const NEVER = 'never';

export const nextExportDue = (today: string, days = EVERY_DAYS): string => addDays(today, days);

export function isExportDue(layout: Pick<Layout, 'exportDue'>, accountCreatedAt: unknown, today: string): boolean {
  if (layout.exportDue === NEVER) return false;
  if (isDay(layout.exportDue)) return layout.exportDue <= today;
  if (typeof accountCreatedAt !== 'string' || Number.isNaN(Date.parse(accountCreatedAt))) return false;
  return addDays(localToday(new Date(accountCreatedAt)), EVERY_DAYS) <= today;
}
