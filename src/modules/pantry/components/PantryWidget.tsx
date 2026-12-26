import { useMemo } from 'react';
import { t } from '@/shared/i18n';
import { WidgetList } from '@/shared/ui/home-widget';
import { useCatalogItems, useMinimums, useStock, useStockRepair, useToday } from '../data/hooks';
import { soonExpiring, toStockViews } from '../data/views';
import { expiryText } from './pantryStyle';

/** Widget „Vorrat“: was abgelaufen ist oder in den nächsten Tagen abläuft */
export default function PantryWidget() {
  const stock = useStock();
  const items = useCatalogItems();
  const today = useToday();
  // Wie am Symbol: Posten umbenannter Artikel auch dann umhängen, wenn der Vorrat zu ist
  useStockRepair(stock, items, useMinimums());
  const rows = useMemo(
    () => stock && items && soonExpiring(toStockViews(stock, items, today), today).map((s) => ({ key: s.id, text: s.name, sub: expiryText(s.expires_on!, today) })),
    [stock, items, today],
  );
  return rows ? <WidgetList items={rows} empty={t('pantry.tile.nothingSoon')} /> : null;
}
