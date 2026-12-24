import { CategoryAvatar } from '@/shared/catalog/CategoryAvatar';
import { t } from '@/shared/i18n';
import { Button } from '@/shared/ui/button';
import type { EntryGroup, EntryView } from '../data/grouping';
import { EntryRow, type EntrySelection } from './EntryRow';

type Handlers = {
  onToggle: (entry: EntryView, checked: boolean) => void;
  onEdit: (entry: EntryView) => void;
  /** gesetzt = Auswahlmodus */
  selection?: EntrySelection;
};

/** Kategorie-Überschrift: kleines Symbol in der Akzentfarbe, Name gedämpft (docs/DESIGN.md, Typografie) */
export function GroupTitle({
  name,
  category,
}: {
  name: string;
  category: { icon?: string | null; image_path?: string | null } | null;
}) {
  return (
    <h3 className="flex items-center gap-2 px-1 pb-2 text-sm font-semibold text-muted-foreground">
      <CategoryAvatar category={category} />
      {name}
    </h3>
  );
}

/** Offene Einträge nach Kategorie, jede Gruppe als ruhige Karte */
export function EntryGroups({ groups, ...handlers }: { groups: EntryGroup[] } & Handlers) {
  return (
    <div className="flex flex-col gap-5">
      {groups.map((group) => (
        <section key={group.key} data-motion={group.key} aria-label={group.category?.name ?? t('catalog.category.none')}>
          <GroupTitle name={group.category?.name ?? t('catalog.category.none')} category={group.category} />
          <ul data-motion-card className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">
            {group.entries.map((entry) => (
              <EntryRow key={entry.id} entry={entry} {...handlers} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

/** Abgehakte Einträge („Im Wagen“) mit „Einkauf abschließen“ */
export function CheckedEntries({
  entries,
  onFinish,
  ...handlers
}: { entries: EntryView[]; onFinish: () => void } & Handlers) {
  const selecting = Boolean(handlers.selection);
  if (!entries.length) return null;
  return (
    <section aria-label={t('shopping.checked.title', { count: entries.length })} className="flex flex-col gap-2">
      <h3 className="px-1 text-sm font-semibold text-muted-foreground">
        {t('shopping.checked.title', { count: entries.length })}
      </h3>
      <ul data-motion-card className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card/60">
        {entries.map((entry) => (
          <EntryRow key={entry.id} entry={entry} {...handlers} />
        ))}
      </ul>
      {selecting ? null : <FinishButton onFinish={onFinish} />}
    </section>
  );
}

function FinishButton({ onFinish }: { onFinish: () => void }) {
  return (
    <Button data-motion="abschliessen" variant="outline" className="mt-1 self-start" onClick={onFinish}>
      {t('shopping.finish')}
    </Button>
  );
}
