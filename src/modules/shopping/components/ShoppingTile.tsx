import { useMemo } from 'react';
import { Plus, ShoppingBasket } from 'lucide-react';
import { t } from '@/shared/i18n';
import { useData } from '@/shared/sync/DataProvider';
import type { TileProps } from '@/shared/modules/types';
import { HomeTile, HomeTileSkeleton, TileAction, TileDot, TileFrame, TileLink, TileNote, TileSection, TileSections, TileText } from '@/shared/ui/home-tile';
import { useCategories, useEntries, useItems, useLists, usePriorityRows } from '../data/hooks';
import { priorityInfo } from '../data/priorities';
import { openByList, tileLists } from '../data/tile';

const ALL = '/einkauf?listen=alle';

/**
 * Kachel „Einkauf“ auf der Startseite (Variante B, Regel in docs/DESIGN.md: das Wichtigste direkt antippbar,
 * keine Statistik): die Listen zum direkten Öffnen, ein roter Punkt bei dringenden Einträgen. Überschrift und
 * „… weitere“ öffnen „Alle Listen“. Breit zeigt die ersten zwei Listen mit ihren offenen Einträgen, Groß vier; abgehakt wird in der Liste.
 * Alles im Einkauf ist im Haushalt gemeinsam: die Kachel zeigt nichts, was andere Mitglieder nicht ohnehin sehen.
 */
export default function ShoppingTile({ size }: TileProps) {
  const { householdId, canWrite } = useData();
  const lists = useLists();
  const entries = useEntries();
  const priorityRows = usePriorityRows();
  const catalog = useItems();
  const categories = useCategories();
  const items = useMemo(
    () => tileLists(lists ?? [], entries ?? [], priorityInfo(priorityRows ?? [], householdId)),
    [lists, entries, priorityRows, householdId],
  );
  const open = useMemo(
    () => (size === 'small' ? [] : openByList(items.slice(0, size === 'large' ? 4 : 2), entries ?? [], catalog ?? [], categories ?? [], priorityInfo(priorityRows ?? [], householdId))),
    [size, items, entries, catalog, categories, priorityRows, householdId],
  );
  if (!lists || !entries || !priorityRows || !catalog || !categories) return <HomeTileSkeleton size={size} />;

  const head = {
    title: t('module.shopping'),
    icon: ShoppingBasket,
    accent: 'shopping',
    to: ALL,
    footer: (
      <>
        {canWrite ? (
          <TileAction to="/einkauf?neu=liste">
            <Plus aria-hidden className="size-4 text-mod-shopping" />
            {t('shopping.tile.new')}
          </TileAction>
        ) : null}
        {open.length && items.length > open.length ? (
          <TileAction to={ALL} className="ml-auto text-muted-foreground">
            {t('shopping.lists.all')}
          </TileAction>
        ) : null}
      </>
    ),
  } as const;

  if (size !== 'small') {
    return (
      <TileFrame {...head} size={size}>
        {open.length ? (
          <TileSections size={size}>
            {open.map(({ list, entries: rows }) => (room) => (
              <TileSection
                title={list.name}
                dot={list.urgent ? <TileDot color="red" label={t('shopping.tile.urgent')} /> : null}
                to={`/einkauf?liste=${list.id}`}
                more={`/einkauf?liste=${list.id}`}
                room={room}
                items={rows}
                itemKey={(entry) => entry.id}
                empty={t('shopping.tile.empty')}
              >
                {(entry) => (
                  <TileLink to={`/einkauf?liste=${list.id}`}>
                    <TileText>{entry.name}</TileText>
                    {entry.level === 'high' ? <TileDot color="red" label={t('shopping.tile.urgentEntry')} /> : null}
                  </TileLink>
                )}
              </TileSection>
            ))}
          </TileSections>
        ) : (
          <TileNote>{t('shopping.tile.noLists')}</TileNote>
        )}
      </TileFrame>
    );
  }

  return (
    <HomeTile
      {...head}
      label={t('shopping.tile.lists')}
      items={items}
      itemKey={(list) => list.id}
      empty={t('shopping.tile.noLists')}
      more={ALL}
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
