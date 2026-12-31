import { useMemo } from 'react';
import { t } from '@/shared/i18n';
import type { WidgetProps } from '@/shared/modules/types';
import { WidgetList, WidgetSections } from '@/shared/ui/home-widget';
import { useCatalogItems, useLocations, useMinimums, useStock, useStockRepair, useToday } from '../data/hooks';
import { belowMinimum, soonExpiring, tileLocations, toStockViews } from '../data/views';
import { expiryText } from './pantryStyle';

/** Widget „Vorrat“: was abgelaufen ist oder in den nächsten Tagen abläuft; Breit und Groß daneben, was unter dem Mindestbestand liegt, Groß dazu die Lagerorte */
export default function PantryWidget({ size }: WidgetProps) {
  const stock = useStock();
  const items = useCatalogItems();
  const locations = useLocations();
  const today = useToday();
  // Wie am Symbol: Posten umbenannter Artikel auch dann umhängen, wenn der Vorrat zu ist
  const minimums = useMinimums();
  useStockRepair(stock, items, minimums);
  const rows = useMemo(
    () => stock && items && soonExpiring(toStockViews(stock, items, today), today).map((s) => ({ key: s.id, text: s.name, sub: expiryText(s.expires_on!, today) })),
    [stock, items, today],
  );
  const missing = useMemo(
    () =>
      size !== 'widget' && stock && items && minimums
        ? belowMinimum(minimums, stock, items).map((b) => ({ key: b.itemId, text: b.name, sub: t('pantry.tile.have', { have: b.have, need: b.need }) }))
        : null,
    [size, stock, items, minimums],
  );
  const places = useMemo(
    () =>
      size === 'large' && stock && items && locations
        ? tileLocations(toStockViews(stock, items, today), locations, today, t('pantry.location.none')).map((l) => ({ key: l.key, text: l.name, sub: t('pantry.tile.count', { count: l.count }) }))
        : null,
    [size, stock, items, locations, today],
  );
  if (!rows) return null;
  if (size === 'widget') return <WidgetList items={rows} empty={t('pantry.tile.nothingSoon')} />;
  if (!missing) return null;
  return (
    <WidgetSections
      size={size}
      sections={[
        { key: 'soon', title: t('pantry.tile.soon'), items: rows, empty: t('pantry.tile.nothingSoon') },
        { key: 'restock', title: t('pantry.tile.restock'), items: missing, empty: t('pantry.tile.nothingMissing') },
        ...(places ? [{ key: 'places', title: t('pantry.tile.locations'), items: places, empty: t('pantry.tile.noLocations') }] : []),
      ]}
    />
  );
}
