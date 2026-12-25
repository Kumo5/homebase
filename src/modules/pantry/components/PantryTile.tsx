import { useMemo } from 'react';
import { Refrigerator } from 'lucide-react';
import { t } from '@/shared/i18n';
import { HomeTile, HomeTileSkeleton, TileDot, TileLink, TileText } from '@/shared/ui/home-tile';
import { useCatalogItems, useLocations, useMinimums, useStock, useStockRepair, useToday } from '../data/hooks';
import { tileLocations, toStockViews } from '../data/views';

const ALL = '/vorrat?lagerorte=alle';

/**
 * Kachel „Vorrat“ auf der Startseite, aufgebaut wie die Einkauf-Kachel (Wunsch 2026-12-19; Regel in docs/DESIGN.md:
 * das Wichtigste direkt antippbar, keine Statistik): die Lagerorte zum direkten Öffnen, ein oranger Punkt,
 * wenn dort etwas abgelaufen ist oder in höchstens 3 Tagen abläuft. Überschrift und „… weitere“ öffnen die
 * Lagerort-Übersicht (einmalige Adresse `?lagerorte=alle`).
 * Der Vorrat ist im Haushalt gemeinsam: die Kachel zeigt nichts, was andere Mitglieder nicht ohnehin sehen.
 */
export default function PantryTile() {
  const stock = useStock();
  const items = useCatalogItems();
  const locations = useLocations();
  const today = useToday();
  // Die Startseite ist fast immer offen: Posten umbenannter Artikel auch dann umhängen, wenn der Vorrat zu ist
  const minimums = useMinimums();
  useStockRepair(stock, items, minimums);
  const content = useMemo(
    () => tileLocations(toStockViews(stock ?? [], items ?? [], today), locations ?? [], today, t('pantry.location.none')),
    [stock, items, locations, today],
  );
  if (!stock || !items || !locations) return <HomeTileSkeleton />;

  return (
    <HomeTile
      title={t('module.pantry')}
      icon={Refrigerator}
      accent="pantry"
      to={ALL}
      label={t('pantry.tile.locations')}
      items={content}
      itemKey={(location) => location.key}
      empty={t('pantry.tile.noLocations')}
      more={ALL}
    >
      {(location) => (
        <TileLink to={`/vorrat?ort=${location.key}`}>
          <TileText>{location.name}</TileText>
          {location.attention ? <TileDot color="orange" label={t('pantry.tile.attention')} /> : null}
        </TileLink>
      )}
    </HomeTile>
  );
}
