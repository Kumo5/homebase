import { SORT_STEP } from '@/shared/catalog/order';
import { nameKey } from '@/shared/catalog/names';
import { formatQuantity } from '@/shared/catalog/units';
import { atEnd, byName, icon, maxPlace, pastTime, quantity, text, textOrNull } from '@/shared/import/read';
import type { ImportRules } from '@/shared/import/types';
import { t } from '@/shared/i18n';
import type { SyncRow } from '@/shared/sync/types';
import { normalPriorityId, priorityPresetRows, storedPriorityId } from './priorities';
import { LIST_NAME_MAX, PRIORITY_NAME_MAX } from './tables';

/** „Einkauf“ gibt es schon: Die Liste aus der Datei heißt dann „Einkauf (Import)“, danach „… (Import 2)“. Nie ein halbes Emoji. */
function freeName(name: string, live: readonly SyncRow[]): string {
  const taken = new Set(live.map((l) => nameKey(String(l.name))));
  for (let i = 0; ; i++) {
    const suffix = i === 0 ? '' : ` (${t('import.suffix')}${i === 1 ? '' : ` ${i}`})`;
    const candidate = i === 0 ? name : name.slice(0, LIST_NAME_MAX - suffix.length).replace(/[\uD800-\uDBFF]$/, '').trimEnd() + suffix;
    if (!taken.has(nameKey(candidate))) return candidate;
  }
}

const place = (row: Record<string, unknown> | undefined) => (typeof row?.sort_order === 'number' ? row.sort_order : 0);

export const importRules: ImportRules = {
  shopping_lists: {
    area: 'module.shopping',
    one: 'import.table.list',
    many: 'import.table.lists',
    read: (row) => ({ name: text(row.name, LIST_NAME_MAX), sort_order: 0 }),
    place: (content, ctx) => ({ ...atEnd(content, ctx), name: freeName(String(content.name), ctx.live) }),
  },
  shopping_priorities: {
    area: 'module.shopping',
    one: 'import.table.priority',
    many: 'import.table.priorities',
    read: (row) => ({ name: text(row.name, PRIORITY_NAME_MAX), color: row.color, icon: icon(row.icon), sort_order: 0 }),
    fixedRow: normalPriorityId,
    sameName: byName,
    // Vor „Normal“ heißt wichtiger: Die neue Priorität bleibt auf ihrer Seite von „Normal“
    place(content, { live, file, read }) {
      const urgent = place(file) < place(read.find('shopping_priorities', normalPriorityId(read.fileHousehold)));
      const normal = live.find((p) => p.id === normalPriorityId(read.householdId));
      return { ...content, sort_order: urgent && normal ? place(normal) - 1 : maxPlace(live) + SORT_STEP };
    },
    seed: priorityPresetRows,
  },
  shopping_list_entries: {
    area: 'module.shopping',
    one: 'import.table.entry',
    many: 'import.table.entries',
    needs: 'item_id',
    follows: 'list_id',
    read(row, ctx) {
      const checkedAt = pastTime(row.checked_at, ctx.now);
      return {
        list_id: row.list_id,
        item_id: row.item_id,
        quantity: quantity(row.quantity),
        unit: textOrNull(row.unit, 20),
        note: textOrNull(row.note, 200),
        category_id: row.category_id ?? null,
        store_id: row.store_id ?? null,
        priority_id: row.priority_id ?? null,
        checked_at: checkedAt,
        checked_by: checkedAt ? ctx.userId : null,
      };
    },
    title: (content, nameOf) => withAmount(nameOf('items', content.item_id), content),
    // Steht der Artikel schon offen auf der Liste?
    alike: (row) => (row.checked_at ? null : `${row.list_id}|${row.item_id}`),
    place: (content, { read }) => ({ ...content, priority_id: storedPriorityId(content.priority_id as string | null, read.householdId) }),
  },
};

function withAmount(name: string, content: Record<string, unknown>): string {
  const amount = formatQuantity(content.quantity as number | null, content.unit as string | null);
  return amount ? `${name}, ${amount}` : name;
}
