import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Check } from 'lucide-react';
import { AddItemBar } from '@/shared/catalog/AddItemBar';
import { selectClass } from '@/shared/catalog/ItemFields';
import type { QuickInput } from '@/shared/catalog/quickInput';
import { formatQuantity } from '@/shared/catalog/units';
import { reportError, toUserMessage } from '@/shared/errors/errors';
import { t } from '@/shared/i18n';
import { useData } from '@/shared/sync/DataProvider';
import { Label } from '@/shared/ui/label';
import { notify } from '@/shared/ui/notify';
import { effectiveList, lastUsedListId } from '../api';
import { addQueued, inAddQueue } from '../data/addQueue';
import { useEntries, useItems, useLists, useShoppingSetup } from '../data/hooks';
import { createList } from '../data/repository';
import type { ShoppingListRow } from '../data/tables';
import { ADD_TEXTS } from './addTexts';

/**
 * Inhalt des Plus-Blatts auf der Startseite: direkt auf eine Liste eintragen, wie im Einkauf („2 l Milch“, „!Milch“). Fehlende
 * Vorlagen entstehen erst hier, nicht schon durch das Ansehen der Startseite. Das Blatt bleibt offen.
 */
export default function QuickAddToList() {
  const ready = useShoppingSetup();
  const { db, userId, householdId } = useData();
  const lists = useLists();
  const items = useItems();
  const entries = useEntries();
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  /** undefined = wird noch ermittelt. Einmal vorbelegt: Trägt jemand anderes etwas ein, springt die Auswahl nicht */
  const [chosen, setChosen] = useState<string | null | undefined>();
  const [done, setDone] = useState<{ key: number; text: string }[]>([]);

  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    lastUsedListId(db, householdId)
      .catch((error: unknown) => {
        reportError(error, 'Zuletzt benutzte Liste');
        return null;
      })
      .then((listId) => !cancelled && setChosen(listId));
    return () => {
      cancelled = true;
    };
  }, [ready, db, householdId]);

  const loaded = ready && chosen !== undefined && Boolean(lists && items && entries);
  useEffect(() => {
    if (loaded) box.current?.querySelector('input')?.focus({ preventScroll: true });
  }, [loaded]);

  const list = effectiveList(lists ?? [], chosen);
  const listId = list?.id;
  const openItemIds = useMemo(
    () => new Set((entries ?? []).filter((e) => e.list_id === listId && !e.checked_at).map((e) => e.item_id)),
    [entries, listId],
  );
  if (!loaded || !lists || !items) return <div className="h-40" aria-busy="true" />;

  async function add(input: QuickInput) {
    const ctx = { userId, householdId };
    try {
      // Alle Listen gelöscht: neue erste Liste. In der Warteschlange, damit zwei schnelle Einträge nicht zwei Listen anlegen
      const target = await inAddQueue(async () => {
        const known = effectiveList((await db.rows('shopping_lists').where('household_id').equals(householdId).toArray()) as ShoppingListRow[], chosen);
        return known ?? (await createList(db, ctx, t('shopping.defaultListName')));
      });
      const { name, known } = await addQueued(db, ctx, target.id, input);
      if (!name) return;
      const item = [formatQuantity(input.quantity, input.unit), name].filter(Boolean).join(' ');
      setDone((now) => [{ key: (now[0]?.key ?? 0) + 1, text: known ?? t('quickAdd.shopping.added', { item, list: target.name }) }, ...now].slice(0, 5));
    } catch (error) {
      reportError(error, 'Schnell hinzufügen');
      notify.error(toUserMessage(error));
      throw error;
    }
  }

  return (
    <div ref={box} className="flex flex-col gap-4">
      {lists.length !== 1 ? (
        <div className="flex flex-col gap-2">
          <Label htmlFor={`${id}-list`} className="text-[15px]">
            {t('quickAdd.shopping.list')}
          </Label>
          <select id={`${id}-list`} value={listId ?? ''} onChange={(e) => setChosen(e.target.value)} className={selectClass}>
            {lists.length ? null : <option value="">{t('quickAdd.shopping.newList', { name: t('shopping.defaultListName') })}</option>}
            {lists.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
        </div>
      ) : null}
      <AddItemBar items={items} openItemIds={openItemIds} texts={ADD_TEXTS} onAdd={add} />
      <ul aria-live="polite" className="flex flex-col gap-1 text-[15px] text-muted-foreground">
        {done.map((line) => (
          <li key={line.key} className="flex gap-2">
            <Check aria-hidden className="mt-0.5 size-5 shrink-0 text-primary" />
            <span className="min-w-0 [overflow-wrap:anywhere]">{line.text}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
