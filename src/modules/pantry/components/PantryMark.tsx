import { t } from '@/shared/i18n';
import type { HomeMarkProps } from '@/shared/modules/types';
import { HomeMark } from '@/shared/ui/home-mark';
import { needsAttention } from '../data/expiry';
import { useCatalogItems, useMinimums, useStock, useStockRepair, useToday } from '../data/hooks';

/** Punkt am Symbol „Vorrat“: etwas ist abgelaufen oder läuft in höchstens 3 Tagen ab */
export default function PantryMark({ show }: HomeMarkProps) {
  const stock = useStock();
  const items = useCatalogItems();
  const minimums = useMinimums();
  const today = useToday();
  // Wie in der Kachel: Posten umbenannter Artikel auch dann umhängen, wenn der Vorrat zu ist
  useStockRepair(stock, items, minimums);
  if (!show || !stock) return null;
  return <HomeMark label={stock.some((s) => needsAttention(s.expires_on, today)) ? t('pantry.mark') : null} />;
}
