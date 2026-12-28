import { AlarmClock, Archive, CircleAlert, MapPin, Refrigerator, Snowflake, Warehouse, type LucideIcon } from 'lucide-react';
import { t } from '@/shared/i18n';
import { own } from '@/shared/lib/own';
import { formatShortDate } from '@/shared/i18n/format';
import { cn } from '@/shared/lib/utils';
import { daysUntil, SOON_DAYS, type ExpiryState } from '../data/expiry';

const LOCATION_ICONS: Record<string, LucideIcon> = {
  fridge: Refrigerator,
  freezer: Snowflake,
  cupboard: Archive,
  cellar: Warehouse,
};

/** Symbol eines Lagerorts (Vorlagen haben eigene, selbst angelegte eine Stecknadel) */
export function locationIcon(icon: string | null | undefined): LucideIcon {
  return own(LOCATION_ICONS, icon) ?? MapPin;
}

/** „abgelaufen seit 2 Tagen“, „läuft heute ab“, „bis 20.12.2026“ */
export function expiryText(expiresOn: string, today: string): string {
  const days = daysUntil(expiresOn, today);
  if (days < -1) return t('pantry.expiry.expiredDays', { count: -days });
  if (days === -1) return t('pantry.expiry.expiredYesterday');
  if (days === 0) return t('pantry.expiry.today');
  if (days === 1) return t('pantry.expiry.tomorrow');
  if (days <= SOON_DAYS) return t('pantry.expiry.inDays', { count: days });
  const [y, m, d] = expiresOn.split('-').map(Number);
  return t('pantry.expiry.until', { date: formatShortDate(new Date(y!, m! - 1, d!)) });
}

/** Ablaufdatum als kleine Angabe in der Zeile: rot = abgelaufen, orange = bald, sonst unauffällig */
export function ExpiryBadge({ expiresOn, state, today }: { expiresOn: string; state: ExpiryState | null; today: string }) {
  const Icon = state === 'expired' ? CircleAlert : AlarmClock;
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1',
        state === 'expired' && 'font-semibold text-prio-rot',
        state === 'soon' && 'font-semibold text-prio-orange',
      )}
    >
      {state === 'expired' || state === 'soon' ? <Icon aria-hidden className="size-3.5" /> : null}
      {expiryText(expiresOn, today)}
    </span>
  );
}
