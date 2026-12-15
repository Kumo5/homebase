import { useId, useState, type FormEvent } from 'react';
import { ImagePicker } from '@/shared/files/ImagePicker';
import type { ImageDraft } from '@/shared/files/types';
import { Trash2 } from 'lucide-react';
import type { CategoryRow, StoreRow } from '@/shared/catalog/tables';
import { ITEM_NAME_MAX } from '@/shared/catalog/names';
import { UNITS } from '@/shared/catalog/units';
import { t } from '@/shared/i18n';
import { Button } from '@/shared/ui/button';
import { Checkbox } from '@/shared/ui/checkbox';
import { FormField } from '@/shared/ui/form-field';
import { Label } from '@/shared/ui/label';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/shared/ui/sheet';
import { entryPatchFromForm, formatQuantityInput } from '../data/entryForm';
import type { EntryView } from '../data/grouping';
import type { EntryPatch } from '../data/repository';
import type { PriorityInfo } from '../data/priorities';
import { effectivePriorityId } from '../data/priorities';
import { shoppingCheckbox } from './EntryRow';
import { colorClasses, priorityIcon } from './priorityStyle';
import { cn } from '@/shared/lib/utils';

const selectClass =
  'h-11 w-full rounded-lg border border-input bg-card px-3 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50';

/**
 * Blatt von unten: Menge, Einheit, Notiz, Kategorie, Favorit; „Von der Liste nehmen“.
 * Wird mit `key={entry.id}` neu erzeugt, damit die Felder immer zum Eintrag passen.
 */
export function EntryEditSheet({
  entry,
  categories,
  stores,
  priorities,
  onClose,
  onSave,
  onRemove,
}: {
  entry: EntryView | null;
  categories: readonly CategoryRow[];
  stores: readonly StoreRow[];
  priorities: PriorityInfo;
  onClose: () => void;
  onSave: (entry: EntryView, patch: EntryPatch, favorite: boolean, name: string, image: ImageDraft) => Promise<void>;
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
          <EditForm
            key={entry.id}
            entry={entry}
            categories={categories}
            stores={stores}
            priorities={priorities}
            onSave={onSave}
            onRemove={onRemove}
          />
        ) : null}
      </SheetContent>
    </Sheet>
  );
}

function EditForm({
  entry,
  categories,
  stores,
  priorities,
  onSave,
  onRemove,
}: {
  entry: EntryView;
  categories: readonly CategoryRow[];
  stores: readonly StoreRow[];
  priorities: PriorityInfo;
  onSave: (entry: EntryView, patch: EntryPatch, favorite: boolean, name: string, image: ImageDraft) => Promise<void>;
  onRemove: (entry: EntryView) => void;
}) {
  const id = useId();
  const [name, setName] = useState(entry.name);
  const [nameError, setNameError] = useState<string | undefined>();
  const [quantity, setQuantity] = useState(formatQuantityInput(entry.quantity));
  const [unit, setUnit] = useState(entry.unit ?? '');
  const [note, setNote] = useState(entry.note ?? '');
  // Nur eine noch vorhandene Kategorie vorbelegen; sonst „Ohne Kategorie“ (passt zur Anzeige in der Liste).
  // Der Startwert wird einmal beim Öffnen festgehalten: Nur wenn die Auswahl davon abweicht, wird gespeichert.
  const [initialCategoryId] = useState(() =>
    entry.category_id && categories.some((c) => c.id === entry.category_id) ? entry.category_id : '',
  );
  const [categoryId, setCategoryId] = useState(initialCategoryId);
  // Geschäft und Priorität: genauso nur speichern, wenn sich die Auswahl ändert
  const [initialStoreId] = useState(() => (entry.store_id && stores.some((s) => s.id === entry.store_id) ? entry.store_id : ''));
  const [storeId, setStoreId] = useState(initialStoreId);
  const [initialPriorityId] = useState(() => effectivePriorityId(entry, priorities));
  const [priorityId, setPriorityId] = useState(initialPriorityId);
  const [favorite, setFavorite] = useState(Boolean(entry.item?.is_favorite));
  // Foto gehört zum Artikel (gilt für alle Listen), wird aber auch hier gepflegt
  const [image, setImage] = useState<ImageDraft>({ kind: 'keep' });
  const [error, setError] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);

  // Eine Einheit, die nicht (mehr) in der Liste steht, trotzdem anzeigen statt still zu verlieren
  const unitOptions = UNITS.map((u) => u.value as string);
  if (unit && !unitOptions.includes(unit)) unitOptions.push(unit);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!name.trim()) {
      setNameError(t('validation.required'));
      return;
    }
    const patch = entryPatchFromForm({
      quantity,
      unit,
      note,
      categoryId,
      initialCategoryId,
      storeId,
      initialStoreId,
      priorityId,
      initialPriorityId,
      normalPriorityId: priorities.normalId,
    });
    if (!patch) {
      setError(t('shopping.entry.quantityInvalid'));
      return;
    }
    setBusy(true);
    try {
      await onSave(entry, patch, favorite, name, image);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-5 px-4 pb-4">
      <SheetHeader className="px-0 pb-0">
        <SheetTitle className="text-[19px] font-semibold [overflow-wrap:anywhere]">{entry.name}</SheetTitle>
        <SheetDescription>{t('shopping.entry.editTitle')}</SheetDescription>
      </SheetHeader>

      <FormField
        id={`${id}-name`}
        label={t('shopping.entry.name')}
        value={name}
        maxLength={ITEM_NAME_MAX}
        autoComplete="off"
        error={nameError}
        onChange={(e) => {
          setName(e.target.value);
          setNameError(undefined);
        }}
      />

      <ImagePicker id={`${id}-image`} currentPath={entry.item?.image_path ?? null} draft={image} onChange={setImage} />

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

      {priorities.list.length ? (
        <fieldset className="flex flex-col gap-2">
          <legend className="pb-2 text-[15px] font-medium">{t('shopping.entry.priority')}</legend>
          <div className="flex flex-wrap gap-2">
            {priorities.list.map((p) => {
              const Icon = priorityIcon(p.icon);
              const active = priorityId === p.id;
              const colors = colorClasses(p.color);
              return (
                <button
                  key={p.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setPriorityId(p.id)}
                  className={cn(
                    'inline-flex h-11 items-center gap-1.5 rounded-full border px-4 text-[15px] font-medium transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none',
                    active ? cn('border-current', colors.soft, colors.text) : 'border-border bg-card hover:bg-muted',
                  )}
                >
                  <Icon aria-hidden className={cn('size-4', colors.text)} />
                  {p.name}
                </button>
              );
            })}
          </div>
        </fieldset>
      ) : null}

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

      {stores.length ? (
        <div className="flex flex-col gap-2">
          <Label htmlFor={`${id}-store`} className="text-[15px]">
            {t('shopping.entry.store')}
          </Label>
          <select
            id={`${id}-store`}
            value={storeId}
            onChange={(e) => setStoreId(e.target.value)}
            aria-describedby={`${id}-store-hint`}
            className={selectClass}
          >
            <option value="">{t('shopping.entry.store.none')}</option>
            {stores.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
          <p id={`${id}-store-hint`} className="text-sm text-muted-foreground">
            {t('shopping.entry.storeHint')}
          </p>
        </div>
      ) : null}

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
