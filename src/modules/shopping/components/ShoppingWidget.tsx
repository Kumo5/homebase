import { useMemo } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { t } from '@/shared/i18n';
import { useData } from '@/shared/sync/DataProvider';
import { WidgetList } from '@/shared/ui/home-widget';
import { effectiveList, lastUsedListId } from '../api';
import { useCategories, useEntries, useItems, useLists, usePriorityRows } from '../data/hooks';
import { priorityInfo } from '../data/priorities';
import { openByList } from '../data/tile';

/** Widget „Einkauf“: offene Einträge der zuletzt benutzten Liste; ihr Name steht nur dabei, wenn es mehrere gibt */
export default function ShoppingWidget() {
  const { db, householdId } = useData();
  const lists = useLists();
  const entries = useEntries();
  const items = useItems();
  const categories = useCategories();
  const priorities = usePriorityRows();
  const used = useLiveQuery(async () => ({ householdId, id: await lastUsedListId(db, householdId) }), [db, householdId]);
  const list = lists && used?.householdId === householdId ? effectiveList(lists, used.id) : null;
  const open = useMemo(
    () =>
      list && entries && items && categories && priorities
        ? (openByList([list], entries, items, categories, priorityInfo(priorities, householdId))[0]?.entries ?? [])
        : null,
    [list, entries, items, categories, priorities, householdId],
  );
  const rows = useMemo(() => (open ?? []).map((e) => ({ key: e.id, text: e.name, urgent: e.level === 'high' && t('shopping.tile.urgentEntry') })), [open]);
  if (!lists || !used || used.householdId !== householdId || (list && !open)) return null;
  return <WidgetList items={rows} note={list && lists.length > 1 ? list.name : undefined} empty={t(list ? 'shopping.tile.empty' : 'shopping.tile.noLists')} />;
}
