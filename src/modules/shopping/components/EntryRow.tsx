import { formatQuantity } from '@/shared/catalog/units';
import { t } from '@/shared/i18n';
import { cn } from '@/shared/lib/utils';
import { Checkbox } from '@/shared/ui/checkbox';
import type { EntryView } from '../data/grouping';

/** Kästchen in der Akzentfarbe des Einkaufs (docs/DESIGN.md: Akzent markiert das Abhak-Kästchen) */
export const shoppingCheckbox =
  'data-checked:border-mod-shopping data-checked:bg-mod-shopping data-checked:text-on-accent focus-visible:ring-mod-shopping/40';

/** Auswahlkreis (Mehrfachauswahl): rund und in der Grundfarbe, damit er nie wie „Abhaken“ aussieht */
const selectCircle = 'rounded-full data-checked:border-primary data-checked:bg-primary data-checked:text-primary-foreground';

export type EntrySelection = { selected: ReadonlySet<string>; onSelect: (entry: EntryView) => void };

function EntryText({ entry, quantity, checked }: { entry: EntryView; quantity: string; checked: boolean }) {
  return (
    <>
      <span className="min-w-0 flex-1">
        <span className={cn('block break-words', checked && 'text-muted-foreground line-through decoration-1')}>
          {entry.name}
        </span>
        {entry.note ? <span className="block text-sm break-words text-muted-foreground">{entry.note}</span> : null}
      </span>
      {quantity ? <span className="shrink-0 text-sm font-medium text-muted-foreground tabular-nums">{quantity}</span> : null}
    </>
  );
}

/**
 * Eine Zeile der Liste: Kästchen zum Abhaken, Name (+ Notiz), Menge rechts.
 * Tippen auf den Namen öffnet die Bearbeitung. Im Auswahlmodus ersetzt ein Auswahlkreis das Kästchen und
 * die ganze Zeile wählt aus (nichts wird dabei abgehakt).
 */
export function EntryRow({
  entry,
  onToggle,
  onEdit,
  selection,
}: {
  entry: EntryView;
  onToggle: (entry: EntryView, checked: boolean) => void;
  onEdit: (entry: EntryView) => void;
  selection?: EntrySelection;
}) {
  const checked = Boolean(entry.checked_at);
  const quantity = formatQuantity(entry.quantity, entry.unit);

  if (selection) {
    const selected = selection.selected.has(entry.id);
    return (
      <li>
        <label
          className={cn(
            'flex min-h-12 cursor-pointer items-center gap-3 py-2 pr-4 pl-4 transition-colors',
            selected && 'bg-primary/8',
          )}
        >
          <Checkbox
            checked={selected}
            onCheckedChange={() => selection.onSelect(entry)}
            aria-label={t('shopping.select.toggle', { name: entry.name })}
            className={selectCircle}
          />
          <EntryText entry={entry} quantity={quantity} checked={checked} />
        </label>
      </li>
    );
  }

  return (
    <li className="flex min-h-12 items-center gap-1 pl-4">
      <Checkbox
        checked={checked}
        onCheckedChange={(value) => onToggle(entry, value === true)}
        aria-label={t('shopping.entry.check', { name: entry.name })}
        className={shoppingCheckbox}
      />
      <button
        type="button"
        onClick={() => onEdit(entry)}
        aria-label={t('shopping.entry.edit', { name: entry.name })}
        className="flex min-h-12 min-w-0 flex-1 items-center gap-3 rounded-lg py-2 pr-4 pl-3 text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        <EntryText entry={entry} quantity={quantity} checked={checked} />
      </button>
    </li>
  );
}
