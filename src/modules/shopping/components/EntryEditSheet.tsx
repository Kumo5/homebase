import { useId, useState, type FormEvent } from 'react';
import { Trash2 } from 'lucide-react';
import type { CategoryRow } from '@/shared/catalog/tables';
import { UNITS } from '@/shared/catalog/units';
import { t } from '@/shared/i18n';
import { Button } from '@/shared/ui/button';
import { Checkbox } from '@/shared/ui/checkbox';
import { FormField } from '@/shared/ui/form-field';
import { Label } from '@/shared/ui/label';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/shared/ui/sheet';
import type { EntryView } from '../data/grouping';
import type { EntryPatch } from '../data/repository';
import { shoppingCheckbox } from './EntryRow';

const selectClass =
  'h-11 w-full rounded-lg border border-input bg-card px-3 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50';

/** „1,5“ → 1.5; leer → null; ungültig → undefined */
function parseQuantity(text: string): number | null | undefined {
  const trimmed = text.trim();
  if (!trimmed) return null;
  const n = Number(trimmed.replace(',', '.'));
  return Number.isFinite(n) && n > 0 && n <= 100000 ? n : undefined;
}

function formatInput(n: number | null): string {
  return n == null ? '' : String(n).replace('.', ',');
}

/**
 * Blatt von unten: Menge, Einheit, Notiz, Kategorie, Favorit; „Von der Liste nehmen“.
 * Wird mit `key={entry.id}` neu erzeugt, damit die Felder immer zum Eintrag passen.
 */
export function EntryEditSheet({
  entry,
  categories,
  onClose,
  onSave,
  onRemove,
}: {
  entry: EntryView | null;
  categories: readonly CategoryRow[];
  onClose: () => void;
  onSave: (entry: EntryView, patch: EntryPatch, favorite: boolean) => Promise<void>;
  onRemove: (entry: EntryView) => void;
}) {
  return (
    <Sheet open={entry !== null} onOpenChange={(open) => !open && onClose()}>
      <SheetContent
        side="bottom"
        // Nicht gleich ins Mengenfeld springen: auf dem Handy würde sonst sofort die Tastatur das Blatt verdecken
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          (event.currentTarget as HTMLElement | null)?.focus();
        }}
        className="mx-auto max-h-[92dvh] w-full max-w-lg overflow-y-auto sm:rounded-b-none">
        {entry ? (
          <EditForm key={entry.id} entry={entry} categories={categories} onSave={onSave} onRemove={onRemove} />
        ) : null}
      </SheetContent>
    </Sheet>
  );
}

function EditForm({
  entry,
  categories,
  onSave,
  onRemove,
}: {
  entry: EntryView;
  categories: readonly CategoryRow[];
  onSave: (entry: EntryView, patch: EntryPatch, favorite: boolean) => Promise<void>;
  onRemove: (entry: EntryView) => void;
}) {
  const id = useId();
  const [quantity, setQuantity] = useState(formatInput(entry.quantity));
  const [unit, setUnit] = useState(entry.unit ?? '');
  const [note, setNote] = useState(entry.note ?? '');
  // Nur eine noch vorhandene Kategorie vorbelegen; sonst „Ohne Kategorie“ (passt zur Anzeige in der Liste)
  const [categoryId, setCategoryId] = useState(
    entry.category_id && categories.some((c) => c.id === entry.category_id) ? entry.category_id : '',
  );
  const initialCategoryId = categoryId;
  const [favorite, setFavorite] = useState(Boolean(entry.item?.is_favorite));
  const [error, setError] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);

  // Eine Einheit, die nicht (mehr) in der Liste steht, trotzdem anzeigen statt still zu verlieren
  const unitOptions = UNITS.map((u) => u.value as string);
  if (unit && !unitOptions.includes(unit)) unitOptions.push(unit);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const q = parseQuantity(quantity);
    if (q === undefined) {
      setError(t('shopping.entry.quantityInvalid'));
      return;
    }
    setBusy(true);
    try {
      await onSave(
        entry,
        {
          quantity: q,
          unit: unit || null,
          note: note.trim().slice(0, 200) || null,
          // Unverändert lassen, wenn die Person nichts gewählt hat (z. B. bei einer gelöschten Kategorie)
          ...(categoryId !== initialCategoryId ? { category_id: categoryId || null } : {}),
        },
        favorite,
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-5 px-4 pb-4">
      <SheetHeader className="px-0 pb-0">
        <SheetTitle className="text-[19px] font-semibold">{entry.name}</SheetTitle>
        <SheetDescription>{t('shopping.entry.editTitle')}</SheetDescription>
      </SheetHeader>

      <div className="grid grid-cols-2 gap-3">
        <FormField
          id={`${id}-quantity`}
          label={t('shopping.entry.quantity')}
          inputMode="decimal"
          value={quantity}
          onChange={(e) => {
            setQuantity(e.target.value);
            setError(undefined);
          }}
          error={error}
          autoComplete="off"
        />
        <div className="flex flex-col gap-2">
          <Label htmlFor={`${id}-unit`} className="text-[15px]">
            {t('shopping.entry.unit')}
          </Label>
          <select id={`${id}-unit`} value={unit} onChange={(e) => setUnit(e.target.value)} className={selectClass}>
            <option value="">{t('shopping.entry.unit.none')}</option>
            {unitOptions.map((u) => (
              <option key={u} value={u}>
                {u}
              </option>
            ))}
          </select>
        </div>
      </div>

      <FormField
        id={`${id}-note`}
        label={t('shopping.entry.note')}
        placeholder={t('shopping.entry.notePlaceholder')}
        value={note}
        maxLength={200}
        onChange={(e) => setNote(e.target.value)}
        autoComplete="off"
      />

      <div className="flex flex-col gap-2">
        <Label htmlFor={`${id}-category`} className="text-[15px]">
          {t('shopping.entry.category')}
        </Label>
        <select
          id={`${id}-category`}
          value={categoryId}
          onChange={(e) => setCategoryId(e.target.value)}
          aria-describedby={`${id}-category-hint`}
          className={selectClass}
        >
          <option value="">{t('catalog.category.none')}</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <p id={`${id}-category-hint`} className="text-sm text-muted-foreground">
          {t('shopping.entry.categoryHint')}
        </p>
      </div>

      <label className="flex min-h-11 cursor-pointer items-center gap-3">
        <Checkbox
          checked={favorite}
          onCheckedChange={(v) => setFavorite(v === true)}
          className={shoppingCheckbox}
        />
        <span>{t('shopping.entry.favorite')}</span>
      </label>

      <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-between">
        <Button type="button" variant="ghost" className="text-destructive" onClick={() => onRemove(entry)}>
          <Trash2 />
          {t('shopping.entry.remove')}
        </Button>
        <Button type="submit" disabled={busy}>
          {t('shopping.entry.save')}
        </Button>
      </div>
    </form>
  );
}
