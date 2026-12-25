import type { ItemRow } from '@/shared/catalog/tables';
import { formatQuantity } from '@/shared/catalog/units';
import { t } from '@/shared/i18n';
import type { SearchProvider } from '@/shared/search/types';
import { expiryText } from './components/pantryStyle';
import { activeLocations } from './data/repository';
import type { LocationRow, StockRow } from './data/tables';
import { byNameThenExpiry, toStockViews } from './data/views';

/** Posten im Vorrat. Ein Treffer öffnet den Posten in seinem Lagerort, bei Gästen nur den Lagerort. */
export const search: SearchProvider = async ({ db, householdId, today }) => {
  const rows = (table: string) => db.rows(table).where('household_id').equals(householdId).toArray();
  const [stock, items, locationRows] = await Promise.all([rows('pantry_stock'), rows('items'), rows('storage_locations')]);
  const locations = new Map(activeLocations(locationRows as LocationRow[]).map((l) => [l.id, l]));
  return toStockViews(stock as StockRow[], items as ItemRow[], today)
    .sort(byNameThenExpiry)
    .map((view) => {
      const location = view.location_id ? locations.get(view.location_id) : undefined;
      const place = location?.name ?? t('pantry.location.none');
      return {
        id: view.id,
        title: view.name,
        detail: [place, view.expires_on ? expiryText(view.expires_on, today) : null].filter(Boolean).join(', '),
        fields: [
          ...(location ? [{ text: location.name, shown: true }] : []),
          ...(view.note ? [{ label: t('search.note'), text: view.note }] : []),
        ],
        trailing: formatQuantity(view.quantity, view.unit) || null,
        to: `/vorrat?ort=${location?.id ?? 'ohne'}&posten=${view.id}`,
      };
    });
};
