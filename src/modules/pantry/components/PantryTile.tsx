import { useId, useMemo } from 'react';
import { Link } from 'react-router';
import { ChevronRight, Refrigerator } from 'lucide-react';
import { t } from '@/shared/i18n';
import { cn } from '@/shared/lib/utils';
import { ModuleIcon } from '@/shared/ui/module-icon';
import { useCatalogItems, useLocations, useMinimums, useStock, useStockRepair, useToday } from '../data/hooks';
import { tileLocations, toStockViews } from '../data/views';

const rowLink =
  'flex min-h-11 items-center gap-3 rounded-lg px-3 transition-colors hover:bg-muted/60 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none';

/**
 * Kachel „Vorrat“ auf der Startseite, aufgebaut wie die Einkauf-Kachel (Wunsch 2026-12-19; Regel in docs/DESIGN.md:
 * das Wichtigste direkt antippbar, keine Statistik): die ersten 5 Lagerorte zum direkten Öffnen, ein oranger Punkt,
 * wenn dort etwas abgelaufen ist oder in höchstens 3 Tagen abläuft. „Alle Lagerorte“ (nur wenn es mehr gibt) und die
 * Überschrift öffnen die Lagerort-Übersicht (einmalige Adresse `?lagerorte=alle`).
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
  const titleId = useId();
  const content = useMemo(
    () => tileLocations(toStockViews(stock ?? [], items ?? [], today), locations ?? [], today, t('pantry.location.none')),
    [stock, items, locations, today],
  );
  if (!stock || !items || !locations) return <div className="h-32 rounded-2xl border border-border bg-card" aria-hidden />;

  return (
    <section aria-labelledby={titleId} className="flex flex-col gap-1 rounded-2xl border border-border bg-card p-2">
      <Link to="/vorrat?lagerorte=alle" className={cn(rowLink, 'group min-h-12 py-1')}>
        <ModuleIcon icon={Refrigerator} accent="pantry" size="sm" />
        <span id={titleId} className="flex-1 font-semibold">
          {t('module.pantry')}
        </span>
        <ChevronRight aria-hidden className="size-5 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
      </Link>

      {content.locations.length ? (
        <ul aria-label={t('pantry.tile.locations')} className="flex flex-col border-t border-border pt-1">
          {content.locations.map((location) => (
            <li key={location.key}>
              <Link to={`/vorrat?ort=${location.key}`} className={rowLink}>
                <span className="min-w-0 flex-1 py-2 break-words">{location.name}</span>
                {location.attention ? (
                  <>
                    <span aria-hidden className="size-2.5 shrink-0 rounded-full bg-prio-orange" />
                    <span className="sr-only">, {t('pantry.tile.attention')}</span>
                  </>
                ) : null}
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="border-t border-border px-3 pt-3 pb-2 text-sm text-muted-foreground">{t('pantry.tile.noLocations')}</p>
      )}

      {content.more ? (
        <div className="border-t border-border pt-1">
          <Link to="/vorrat?lagerorte=alle" className={cn(rowLink, 'text-sm font-semibold text-muted-foreground')}>
            {t('pantry.tile.all')}
          </Link>
        </div>
      ) : null}
    </section>
  );
}
