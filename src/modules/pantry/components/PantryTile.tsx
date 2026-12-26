import { useMemo } from 'react';
import { Refrigerator } from 'lucide-react';
import { t } from '@/shared/i18n';
import type { TileProps } from '@/shared/modules/types';
import { useData } from '@/shared/sync/DataProvider';
import { HomeTile, HomeTileSkeleton, TileDot, TileFrame, TileLink, TileSection, TileSections, TileText, type TileRoom } from '@/shared/ui/home-tile';
import { useCatalogItems, useLocations, useMinimums, useStock, useStockRepair, useToday } from '../data/hooks';
import { belowMinimum, soonExpiring, tileLocations, toStockViews } from '../data/views';
import { expiryText } from './pantryStyle';

const ALL = '/vorrat?lagerorte=alle';
const SOON = '/vorrat?filter=bald';
const RESTOCK = '/vorrat?filter=nachkaufen';

/**
 * Kachel „Vorrat“ auf der Startseite, aufgebaut wie die Einkauf-Kachel (Wunsch 2026-12-19; Regel in docs/DESIGN.md:
 * das Wichtigste direkt antippbar, keine Statistik): die Lagerorte zum direkten Öffnen, ein oranger Punkt,
 * wenn dort etwas abgelaufen ist oder in höchstens 3 Tagen abläuft. Überschrift und „… weitere“ öffnen die
 * Lagerort-Übersicht (einmalige Adresse `?lagerorte=alle`).
 * Breit zeigt daneben, was bald abläuft, Groß dazu, was unter dem Mindestbestand liegt.
 * Der Vorrat ist im Haushalt gemeinsam: die Kachel zeigt nichts, was andere Mitglieder nicht ohnehin sehen.
 */
export default function PantryTile({ size }: TileProps) {
  // Gäste können einen Posten nicht öffnen, für sie führt der Tipp in die Liste
  const { canWrite } = useData();
  const stock = useStock();
  const items = useCatalogItems();
  const locations = useLocations();
  const today = useToday();
  // Die Startseite ist fast immer offen: Posten umbenannter Artikel auch dann umhängen, wenn der Vorrat zu ist
  const minimums = useMinimums();
  useStockRepair(stock, items, minimums);
  const views = useMemo(() => toStockViews(stock ?? [], items ?? [], today), [stock, items, today]);
  const content = useMemo(() => tileLocations(views, locations ?? [], today, t('pantry.location.none')), [views, locations, today]);
  if (!stock || !items || !locations || !minimums) return <HomeTileSkeleton size={size} />;

  const head = { title: t('module.pantry'), icon: Refrigerator, accent: 'pantry', to: ALL } as const;
  const place = (location: (typeof content)[number]) => (
    <TileLink to={`/vorrat?ort=${location.key}`}>
      <TileText>{location.name}</TileText>
      {location.attention ? <TileDot color="orange" label={t('pantry.tile.attention')} /> : null}
    </TileLink>
  );

  if (size === 'small') {
    return (
      <HomeTile {...head} label={t('pantry.tile.locations')} items={content} itemKey={(l) => l.key} empty={t('pantry.tile.noLocations')} more={ALL}>
        {place}
      </HomeTile>
    );
  }

  const sections = [
    (room: TileRoom) => (
      <TileSection title={t('pantry.tile.locations')} to={ALL} more={ALL} room={room} items={content} itemKey={(l) => l.key} empty={t('pantry.tile.noLocations')}>
        {place}
      </TileSection>
    ),
    (room: TileRoom) => (
      <TileSection title={t('pantry.tile.soon')} to={SOON} more={SOON} room={room} items={soonExpiring(views, today)} itemKey={(s) => s.id} empty={t('pantry.tile.nothingSoon')}>
        {(s) => (
          <TileLink to={canWrite ? `/vorrat?posten=${s.id}` : SOON}>
            <TileText sub={expiryText(s.expires_on!, today)}>{s.name}</TileText>
          </TileLink>
        )}
      </TileSection>
    ),
    (room: TileRoom) => (
      <TileSection title={t('pantry.tile.restock')} to={RESTOCK} more={RESTOCK} room={room} items={belowMinimum(minimums, stock, items)} itemKey={(b) => b.itemId} empty={t('pantry.tile.nothingMissing')}>
        {(b) => (
          <TileLink to={RESTOCK}>
            <TileText sub={t('pantry.tile.have', { have: b.have, need: b.need })}>{b.name}</TileText>
          </TileLink>
        )}
      </TileSection>
    ),
  ];
  return (
    <TileFrame {...head} size={size}>
      <TileSections size={size}>{sections}</TileSections>
    </TileFrame>
  );
}
