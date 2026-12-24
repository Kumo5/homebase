import { t, type TextKey } from '@/shared/i18n';
import { formatNumber } from '@/shared/i18n/format';

export const amount = (count: number, one: TextKey, many: TextKey): string => `${formatNumber(count)} ${t(count === 1 ? one : many)}`;
/** „1 Eintrag“, „42 Einträge“ */
export const entries = (count: number): string => amount(count, 'import.table.entry', 'import.table.entries');
