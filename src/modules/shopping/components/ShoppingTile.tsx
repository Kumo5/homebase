import { useMemo } from 'react';
import { Plus, ShoppingBasket } from 'lucide-react';
import { t } from '@/shared/i18n';
import { useData } from '@/shared/sync/DataProvider';
import { HomeTile, HomeTileSkeleton, TileAction, TileDot, TileLink, TileText } from '@/shared/ui/home-tile';
import { useEntries, useLists, usePriorityRows } from '../data/hooks';
import { priorityInfo } from '../data/priorities';
import { tileLists } from '../data/tile';

const ALL = '/einkauf?listen=alle';

/**
 * Kachel „Einkauf“ auf der Startseite (Variante B, Regel in docs/DESIGN.md: das Wichtigste direkt antippbar,
 * keine Statistik): die Listen zum direkten Öffnen, ein roter Punkt bei dringenden Einträgen. Überschrift und
 * „… weitere“ öffnen „Alle Listen“.
 * Alles im Einkauf ist im Haushalt gemeinsam: die Kachel zeigt nichts, was andere Mitglieder nicht ohnehin sehen.
 */
export default function ShoppingTile() {
  const { householdId, canWrite } = useData();
  const lists = useLists();
  const entries = useEntries();
  const priorityRows = usePriorityRows();
  const items = useMemo(
    () => tileLists(lists ?? [], entries ?? [], priorityInfo(priorityRows ?? [], householdId)),
    [lists, entries, priorityRows, householdId],
  );
  if (!lists || !entries || !priorityRows) return <HomeTileSkeleton />;

  return (
    <HomeTile
      title={t('module.shopping')}
      icon={ShoppingBasket}
      accent="shopping"
      to={ALL}
      label={t('shopping.tile.lists')}
      items={items}
      itemKey={(list) => list.id}
      empty={t('shopping.tile.noLists')}
      more={ALL}
      footer={
        canWrite ? (
          <TileAction to="/einkauf?neu=liste">
            <Plus aria-hidden className="size-4 text-mod-shopping" />
            {t('shopping.tile.new')}
          </TileAction>
        ) : null
      }
    >
      {(list) => (
        <TileLink to={`/einkauf?liste=${list.id}`}>
          <TileText>{list.name}</TileText>
          {list.urgent ? <TileDot color="red" label={t('shopping.tile.urgent')} /> : null}
        </TileLink>
      )}
    </HomeTile>
  );
}
