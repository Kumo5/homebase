import { t } from '@/shared/i18n';
import type { HomeMarkProps } from '@/shared/modules/types';
import { HomeMark } from '@/shared/ui/home-mark';
import { useEntries, useLists } from '../data/hooks';
import { openEntryCount } from '../data/tile';

/** Zahl am Symbol „Einkauf“: offene Einträge aller Listen */
export default function ShoppingMark({ show }: HomeMarkProps) {
  const lists = useLists();
  const entries = useEntries();
  if (!show || !lists || !entries) return null;
  const count = openEntryCount(lists, entries);
  return <HomeMark accent="shopping" count={count} label={count ? t(count === 1 ? 'shopping.mark.one' : 'shopping.mark', { count }) : null} />;
}
