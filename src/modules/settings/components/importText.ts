import { t, type TextKey } from '@/shared/i18n';
import { formatNumber } from '@/shared/i18n/format';

export const amount = (count: number, one: TextKey, many: TextKey): string => `${formatNumber(count)} ${t(count === 1 ? one : many)}`;
/** „1 Eintrag“, „42 Einträge“ */
export const entries = (count: number): string => amount(count, 'import.table.entry', 'import.table.entries');
/** „12 Einträge und 3 Fotos“; Fotos nur, wenn sie zu Vorhandenem kommen */
export function entriesAndPhotos(count: number, photos = 0): string {
  const added = amount(photos, 'import.photo', 'import.photos');
  return !photos ? entries(count) : count ? t('import.and', { a: entries(count), b: added }) : added;
}
