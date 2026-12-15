import { useState } from 'react';
import { ImageIcon, Store } from 'lucide-react';
import { formatQuantity } from '@/shared/catalog/units';
import { ImageViewer } from '@/shared/files/ImageViewer';
import { Thumbnail } from '@/shared/files/Thumbnail';
import { t } from '@/shared/i18n';
import { cn } from '@/shared/lib/utils';
import { Checkbox } from '@/shared/ui/checkbox';
import type { EntryView } from '../data/grouping';
import { colorClasses, PriorityBadge } from './priorityStyle';

/** Kästchen in der Akzentfarbe des Einkaufs (docs/DESIGN.md: Akzent markiert das Abhak-Kästchen) */
export const shoppingCheckbox =
  'data-checked:border-mod-shopping data-checked:bg-mod-shopping data-checked:text-on-accent focus-visible:ring-mod-shopping/40';

/** Auswahlkreis (Mehrfachauswahl): rund und in der Grundfarbe, damit er nie wie „Abhaken“ aussieht */
const selectCircle = 'rounded-full data-checked:border-primary data-checked:bg-primary data-checked:text-primary-foreground';

export type EntrySelection = { selected: ReadonlySet<string>; onSelect: (entry: EntryView) => void };

/** Zusatzzeile unter dem Namen: Priorität (außer Normal) und Geschäft; abgehakt ohne Hervorhebung */
export function EntryMeta({ entry, checked }: { entry: EntryView; checked: boolean }) {
  const showPriority = !checked && entry.level !== 'normal' && entry.priority;
  if (!showPriority && !entry.store) return null;
  return (
    <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm text-muted-foreground">
      {showPriority ? <PriorityBadge priority={entry.priority} level={entry.level} /> : null}
      {entry.store ? (
        <span className="inline-flex min-w-0 items-center gap-1">
          <Store aria-hidden className="size-3.5 shrink-0" />
          <span className="sr-only">{t('shopping.entry.store')}: </span>
          <span className="break-words">{entry.store.name}</span>
        </span>
      ) : null}
    </span>
  );
}

/** Foto des Artikels in der Zeile (ca. 40 px), nur wenn der Artikel eines hat */
export function EntryThumbnail({ entry, placeholder = false }: { entry: EntryView; placeholder?: boolean }) {
  // placeholder: im Knopf zum Vergrößern ein Symbol zeigen, solange das Bild noch nicht auf dem Gerät ist
  return (
    <Thumbnail
      path={entry.item?.image_path}
      className="size-10"
      fallback={
        placeholder ? (
          <span className="flex size-10 items-center justify-center rounded-lg bg-muted text-muted-foreground">
            <ImageIcon aria-hidden className="size-5" />
          </span>
        ) : null
      }
    />
  );
}

/** Wichtige Einträge (Priorität vor „Normal“) bekommen links einen farbigen Rand */
export function highlightClass(entry: EntryView): string {
  if (entry.checked_at || entry.level !== 'high' || !entry.priority) return '';
  return cn('border-l-4', colorClasses(entry.priority.color).border);
}

function EntryText({ entry, quantity, checked }: { entry: EntryView; quantity: string; checked: boolean }) {
  return (
    <>
      <span className="min-w-0 flex-1">
        <span className={cn('block break-words', checked && 'text-muted-foreground line-through decoration-1')}>
          {entry.name}
        </span>
        <EntryMeta entry={entry} checked={checked} />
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
  const [viewing, setViewing] = useState(false);
  const imagePath = entry.item?.image_path ?? null;

  if (selection) {
    const selected = selection.selected.has(entry.id);
    return (
      <li className={highlightClass(entry)}>
        <label
          className={cn(
            'flex min-h-12 cursor-pointer items-center gap-3 py-2 pr-4 transition-colors',
            highlightClass(entry) ? 'pl-3' : 'pl-4',
            selected && 'bg-primary/8',
          )}
        >
          <Checkbox
            checked={selected}
            onCheckedChange={() => selection.onSelect(entry)}
            aria-label={t('shopping.select.toggle', { name: entry.name })}
            className={selectCircle}
          />
          <EntryThumbnail entry={entry} />
          <EntryText entry={entry} quantity={quantity} checked={checked} />
        </label>
      </li>
    );
  }

  return (
    <li className={cn('flex min-h-12 items-center gap-1 pl-4', highlightClass(entry) && cn(highlightClass(entry), 'pl-3'))}>
      <Checkbox
        checked={checked}
        onCheckedChange={(value) => onToggle(entry, value === true)}
        aria-label={t('shopping.entry.check', { name: entry.name })}
        className={shoppingCheckbox}
      />
      {imagePath ? (
        <>
          <button
            type="button"
            onClick={() => setViewing(true)}
            aria-label={t('files.show', { name: entry.name })}
            className="ml-2 flex size-11 shrink-0 items-center justify-center rounded-lg outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            <EntryThumbnail entry={entry} placeholder />
          </button>
          <ImageViewer path={viewing ? imagePath : null} name={entry.name} onClose={() => setViewing(false)} />
        </>
      ) : null}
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
