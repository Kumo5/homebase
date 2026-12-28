import { useMemo } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { t } from '@/shared/i18n';
import { useData } from '@/shared/sync/DataProvider';
import type { WidgetProps } from '@/shared/modules/types';
import { WidgetList, WidgetSections } from '@/shared/ui/home-widget';
import { effectiveList, lastUsedListId } from '../api';
import { useCategories, useEntries, useItems, useLists, usePriorityRows } from '../data/hooks';
import { priorityInfo } from '../data/priorities';
import { openByList } from '../data/tile';

const NONE: never[] = [];

/** Widget „Einkauf“: offene Einträge der zuletzt benutzten Liste; ihr Name steht nur dabei, wenn es mehrere gibt. Breit zeigt zwei Listen, Groß vier, die zuletzt benutzte zuerst. */
export default function ShoppingWidget({ size }: WidgetProps) {
  const { db, householdId } = useData();
  const lists = useLists();
  const entries = useEntries();
  const items = useItems();
  const categories = useCategories();
  const priorities = usePriorityRows();
  const used = useLiveQuery(async () => ({ householdId, id: await lastUsedListId(db, householdId) }), [db, householdId]);
  const list = lists && used?.householdId === householdId ? effectiveList(lists, used.id) : null;
  const sections = useMemo(() => {
    if (!list || !lists || !entries || !items || !categories || !priorities) return null;
    const wanted = [list, ...(size === 'widget' ? [] : lists.filter((l) => l.id !== list.id).slice(0, size === 'large' ? 3 : 1))];
    return openByList(wanted, entries, items, categories, priorityInfo(priorities, householdId)).map((open) => ({
      key: open.list.id,
      title: open.list.name,
      items: open.entries.map((e) => ({ key: e.id, text: e.name, urgent: e.level === 'high' && t('shopping.tile.urgentEntry') })),
      empty: t('shopping.tile.empty'),
    }));
  }, [list, lists, entries, items, categories, priorities, householdId, size]);
  if (!lists || !used || used.householdId !== householdId || (list && !sections)) return null;
  if (sections && size !== 'widget') return <WidgetSections size={size} sections={sections} />;
  return <WidgetList items={sections?.[0]?.items ?? NONE} note={list && lists.length > 1 ? list.name : undefined} empty={t(list ? 'shopping.tile.empty' : 'shopping.tile.noLists')} />;
}
