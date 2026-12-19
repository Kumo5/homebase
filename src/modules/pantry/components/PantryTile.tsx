import { useId, useMemo } from 'react';
import { Link } from 'react-router';
import { ChevronRight, Refrigerator } from 'lucide-react';
import { t } from '@/shared/i18n';
import { cn } from '@/shared/lib/utils';
import { ModuleIcon } from '@/shared/ui/module-icon';
import { useCatalogItems, useMinimums, useStock, useStockRepair, useToday } from '../data/hooks';
import { expiringStock, toStockViews } from '../data/views';
import { ExpiryBadge } from './pantryStyle';

const rowLink =
  'flex min-h-11 items-center gap-3 rounded-lg px-3 transition-colors hover:bg-muted/60 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none';

/**
 * Kachel „Vorrat“ auf der Startseite (Regel in docs/DESIGN.md: das Wichtigste direkt antippbar, keine Statistik):
 * bis zu 5 Posten, die abgelaufen sind oder in höchstens 3 Tagen ablaufen; antippen öffnet den Posten.
 * „Alle anzeigen“ (nur wenn es mehr gibt) öffnet den Vorrat mit dem Filter „Läuft bald ab“.
 * Der Vorrat ist im Haushalt gemeinsam: die Kachel zeigt nichts, was andere Mitglieder nicht ohnehin sehen.
 */
export default function PantryTile() {
  const stock = useStock();
  const items = useCatalogItems();
  const today = useToday();
  // Die Startseite ist fast immer offen: Posten umbenannter Artikel auch dann umhängen, wenn der Vorrat zu ist
  const minimums = useMinimums();
  useStockRepair(stock, items, minimums);
  const titleId = useId();
  const content = useMemo(() => expiringStock(toStockViews(stock ?? [], items ?? [], today), today), [stock, items, today]);
  if (!stock || !items) return <div className="h-32 rounded-2xl border border-border bg-card" aria-hidden />;

  return (
    <section aria-labelledby={titleId} className="flex flex-col gap-1 rounded-2xl border border-border bg-card p-2">
      <Link to="/vorrat" className={cn(rowLink, 'group min-h-12 py-1')}>
        <ModuleIcon icon={Refrigerator} accent="pantry" size="sm" />
        <span id={titleId} className="flex-1 font-semibold">
          {t('module.pantry')}
        </span>
        <ChevronRight aria-hidden className="size-5 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
      </Link>

      {content.rows.length ? (
        <ul aria-label={t('pantry.tile.expiring')} className="flex flex-col border-t border-border pt-1">
          {content.rows.map((row) => (
            <li key={row.id}>
              <Link to={`/vorrat?posten=${row.id}`} className={cn(rowLink, 'flex-wrap gap-x-3 gap-y-0 py-1.5')}>
                <span className="min-w-0 flex-1 break-words">{row.name}</span>
                <span className="text-sm">
                  <ExpiryBadge expiresOn={row.expires_on!} state={row.state} today={today} />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="border-t border-border px-3 pt-3 pb-2 text-sm text-muted-foreground">{t('pantry.tile.nothing')}</p>
      )}

      {content.more ? (
        <div className="border-t border-border pt-1">
          <Link to="/vorrat?ort=alle&filter=bald" className={cn(rowLink, 'text-sm font-semibold text-muted-foreground')}>
            {t('pantry.tile.all')}
          </Link>
        </div>
      ) : null}
    </section>
  );
}
