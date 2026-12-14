import { useMemo } from 'react';
import { Link } from 'react-router';
import { ChevronRight, ShoppingBasket } from 'lucide-react';
import { t } from '@/shared/i18n';
import { useData } from '@/shared/sync/DataProvider';
import { ModuleIcon } from '@/shared/ui/module-icon';
import { useEntries, useLists, usePriorityRows } from '../data/hooks';
import { effectivePriorityId, priorityInfo, priorityLevel } from '../data/priorities';

/** Zahlen für die Kachel: offene Einträge (nur nicht gelöschte Listen), davon wichtige, Liste mit den meisten */
export function tileSummary(
  lists: readonly { id: string; name: string }[],
  entries: readonly { list_id: string; checked_at: string | null; deleted_at: string | null; priority_id?: string | null }[],
  info: ReturnType<typeof priorityInfo>,
) {
  const active = new Map(lists.map((l) => [l.id, l]));
  const counts = new Map<string, number>();
  let open = 0;
  let urgent = 0;
  for (const e of entries) {
    if (e.deleted_at || e.checked_at || !active.has(e.list_id)) continue;
    open++;
    counts.set(e.list_id, (counts.get(e.list_id) ?? 0) + 1);
    if (priorityLevel(effectivePriorityId(e, info), info) === 'high') urgent++;
  }
  let top: { id: string; name: string; count: number } | null = null;
  for (const list of lists) {
    const count = counts.get(list.id) ?? 0;
    if (count > 0 && (!top || count > top.count)) top = { id: list.id, name: list.name, count };
  }
  return { open, urgent, top };
}

/**
 * Kachel „Einkauf“ auf der Startseite: offene Artikel, davon wichtige (Priorität vor „Normal“), die Liste
 * mit den meisten Einträgen. Antippen öffnet diese Liste. Alles im Einkauf ist im Haushalt gemeinsam,
 * die Kachel zeigt also nichts, was andere Mitglieder nicht ohnehin sehen.
 */
export default function ShoppingTile() {
  const { householdId } = useData();
  const lists = useLists();
  const entries = useEntries();
  const priorityRows = usePriorityRows();
  const summary = useMemo(
    () => tileSummary(lists ?? [], entries ?? [], priorityInfo(priorityRows ?? [], householdId)),
    [lists, entries, priorityRows, householdId],
  );
  if (!lists || !entries || !priorityRows) return <div className="h-32 rounded-2xl border border-border bg-card" aria-hidden />;

  const headline =
    summary.open === 0
      ? t('shopping.tile.open.none')
      : summary.open === 1
        ? t('shopping.tile.open.one')
        : t('shopping.tile.open.many', { count: summary.open });

  return (
    <Link
      to={summary.top ? `/einkauf?liste=${summary.top.id}` : '/einkauf'}
      className="group flex min-h-32 flex-col gap-3 rounded-2xl border border-border bg-card p-5 transition-colors hover:bg-muted/60 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
    >
      <span className="flex items-center gap-3">
        <ModuleIcon icon={ShoppingBasket} accent="shopping" size="sm" />
        <span className="flex-1 font-semibold">{t('module.shopping')}</span>
        <ChevronRight aria-hidden className="size-5 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
      </span>
      <span className="flex flex-col gap-1">
        <span className="text-[22px] leading-tight font-bold tabular-nums">{headline}</span>
        {summary.urgent > 0 ? (
          <span className="text-[15px] font-semibold text-prio-rot">
            {summary.urgent === 1 ? t('shopping.tile.urgent.one') : t('shopping.tile.urgent.many', { count: summary.urgent })}
          </span>
        ) : null}
        <span className="text-sm break-words text-muted-foreground">
          {summary.top ? t('shopping.tile.list', { name: summary.top.name, count: summary.top.count }) : t('shopping.tile.empty')}
        </span>
      </span>
    </Link>
  );
}
