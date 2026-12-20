import { useId, useMemo } from 'react';
import { Link } from 'react-router';
import { ChevronRight, Plus, ShoppingBasket } from 'lucide-react';
import { t } from '@/shared/i18n';
import { cn } from '@/shared/lib/utils';
import { useData } from '@/shared/sync/DataProvider';
import { ModuleIcon } from '@/shared/ui/module-icon';
import { useEntries, useLists, usePriorityRows } from '../data/hooks';
import { priorityInfo } from '../data/priorities';
import { tileLists } from '../data/tile';

const rowLink =
  'flex min-h-11 items-center gap-3 rounded-lg px-3 transition-colors hover:bg-muted/60 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none';

/**
 * Kachel „Einkauf“ auf der Startseite (Variante B, Regel in docs/DESIGN.md: das Wichtigste direkt antippbar,
 * keine Statistik): die ersten Listen zum direkten Öffnen, ein roter Punkt bei dringenden Einträgen,
 * darunter „Alle Listen“ (nur wenn es mehr gibt) und „Neue Liste“. Die Überschrift öffnet den Einkauf.
 * Alles im Einkauf ist im Haushalt gemeinsam: die Kachel zeigt nichts, was andere Mitglieder nicht ohnehin sehen.
 */
export default function ShoppingTile() {
  const { householdId, canWrite } = useData();
  const lists = useLists();
  const entries = useEntries();
  const priorityRows = usePriorityRows();
  const titleId = useId();
  const content = useMemo(
    () => tileLists(lists ?? [], entries ?? [], priorityInfo(priorityRows ?? [], householdId)),
    [lists, entries, priorityRows, householdId],
  );
  if (!lists || !entries || !priorityRows) return <div className="h-32 rounded-2xl border border-border bg-card" aria-hidden />;

  return (
    <section aria-labelledby={titleId} className="flex flex-col gap-1 rounded-2xl border border-border bg-card p-2">
      <Link to="/einkauf?listen=alle" className={cn(rowLink, 'group min-h-12 py-1')}>
        <ModuleIcon icon={ShoppingBasket} accent="shopping" size="sm" />
        <span id={titleId} className="flex-1 font-semibold">
          {t('module.shopping')}
        </span>
        <ChevronRight aria-hidden className="size-5 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
      </Link>

      {content.lists.length ? (
        <ul aria-label={t('shopping.tile.lists')} className="flex flex-col border-t border-border pt-1">
          {content.lists.map((list) => (
            <li key={list.id}>
              <Link to={`/einkauf?liste=${list.id}`} className={rowLink}>
                <span className="min-w-0 flex-1 py-2 break-words">{list.name}</span>
                {list.urgent ? (
                  <>
                    <span aria-hidden className="size-2.5 shrink-0 rounded-full bg-prio-rot" />
                    <span className="sr-only">, {t('shopping.tile.urgent')}</span>
                  </>
                ) : null}
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="border-t border-border px-3 pt-3 pb-2 text-sm text-muted-foreground">{t('shopping.tile.noLists')}</p>
      )}

      {content.more || canWrite ? (
        <div className="flex flex-wrap items-center gap-1 border-t border-border pt-1">
          {content.more ? (
            <Link to="/einkauf?listen=alle" className={cn(rowLink, 'text-sm font-semibold text-muted-foreground')}>
              {t('shopping.tile.all')}
            </Link>
          ) : null}
          {canWrite ? (
            <Link to="/einkauf?neu=liste" className={cn(rowLink, 'ml-auto text-sm font-semibold')}>
              <Plus aria-hidden className="size-4 text-mod-shopping" />
              {t('shopping.tile.new')}
            </Link>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
