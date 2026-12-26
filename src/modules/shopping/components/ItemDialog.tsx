import { useId, useState, type FormEvent } from 'react';
import { Trash2 } from 'lucide-react';
import type { ItemDefaults } from '@/shared/catalog/manage';
import { ITEM_NAME_MAX } from '@/shared/catalog/names';
import type { CategoryRow, ItemRow, StoreRow } from '@/shared/catalog/tables';
import { UNITS } from '@/shared/catalog/units';
import { ImagePicker } from '@/shared/files/ImagePicker';
import type { ImageDraft } from '@/shared/files/types';
import { t } from '@/shared/i18n';
import { useUnsaved } from '@/shared/lib/unsaved';
import { Button } from '@/shared/ui/button';
import { Checkbox } from '@/shared/ui/checkbox';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/shared/ui/dialog';
import { FormField } from '@/shared/ui/form-field';
import { Label } from '@/shared/ui/label';
import { formatQuantityInput, parseQuantity } from '../data/entryForm';
import { shoppingCheckbox } from './EntryRow';

const selectClass =
  'h-11 w-full rounded-lg border border-input bg-card px-3 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50';

export type ItemEditInput = { name: string; defaults: ItemDefaults; image: ImageDraft };

/** Bekannten Artikel bearbeiten: Name, Foto, Kategorie, Geschäft, Standardmenge, Favorit; „Vergessen“ */
export function ItemDialog({
  item,
  categories,
  stores,
  onClose,
  onSave,
  onForget,
}: {
  item: ItemRow | null;
  categories: readonly CategoryRow[];
  stores: readonly StoreRow[];
  onClose: () => void;
  onSave: (item: ItemRow, input: ItemEditInput) => Promise<void>;
  onForget: (item: ItemRow) => void;
}) {
  return (
    <Dialog open={item !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto">
        {item ? (
          <ItemForm key={item.id} item={item} categories={categories} stores={stores} onSave={onSave} onForget={onForget} />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function ItemForm({
  item,
  categories,
  stores,
  onSave,
  onForget,
}: {
  item: ItemRow;
  categories: readonly CategoryRow[];
  stores: readonly StoreRow[];
  onSave: (item: ItemRow, input: ItemEditInput) => Promise<void>;
  onForget: (item: ItemRow) => void;
}) {
  const id = useId();
  const [name, setName] = useState(item.name);
  const [nameError, setNameError] = useState<string | undefined>();
  // gelöschte Kategorie/Geschäft nicht vorbelegen (wie im Eintrag); nur Geändertes wird gespeichert
  const [initialCategory] = useState(() => (item.category_id && categories.some((c) => c.id === item.category_id) ? item.category_id : ''));
  const [category, setCategory] = useState(initialCategory);
  const [initialStore] = useState(() =>
    item.default_store_id && stores.some((s) => s.id === item.default_store_id) ? item.default_store_id : '',
  );
  const [store, setStore] = useState(initialStore);
  const [quantity, setQuantity] = useState(formatQuantityInput(item.default_quantity));
  const [quantityError, setQuantityError] = useState<string | undefined>();
  const [unit, setUnit] = useState(item.default_unit ?? '');
  const [favorite, setFavorite] = useState(item.is_favorite);
  const [image, setImage] = useState<ImageDraft>({ kind: 'keep' });
  const [busy, setBusy] = useState(false);
  useUnsaved({ name, category, store, quantity, unit, favorite, image });

  const unitOptions = UNITS.map((u) => u.value as string);
  if (unit && !unitOptions.includes(unit)) unitOptions.push(unit);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!name.trim()) return setNameError(t('validation.required'));
    const parsed = parseQuantity(quantity);
    if (parsed === undefined) return setQuantityError(t('shopping.entry.quantityInvalid'));
    const defaults: ItemDefaults = {
      is_favorite: favorite,
      default_quantity: parsed,
      default_unit: parsed === null ? null : unit || null,
      ...(category !== initialCategory ? { category_id: category || null } : {}),
      ...(store !== initialStore ? { default_store_id: store || null } : {}),
    };
    setBusy(true);
    try {
      await onSave(item, { name, defaults, image });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-5">
      <DialogHeader>
        <DialogTitle className="[overflow-wrap:anywhere]">{t('shopping.items.editTitle')}</DialogTitle>
        <DialogDescription>{item.name}</DialogDescription>
      </DialogHeader>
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
      <ImagePicker id={`${id}-image`} currentPath={item.image_path ?? null} draft={image} onChange={setImage} />
      <div className="flex flex-col gap-2">
        <Label htmlFor={`${id}-category`} className="text-[15px]">
          {t('shopping.entry.category')}
        </Label>
        <select id={`${id}-category`} value={category} onChange={(e) => setCategory(e.target.value)} className={selectClass}>
          <option value="">{t('catalog.category.none')}</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </div>
      {stores.length ? (
        <div className="flex flex-col gap-2">
          <Label htmlFor={`${id}-store`} className="text-[15px]">
            {t('shopping.entry.store')}
          </Label>
          <select id={`${id}-store`} value={store} onChange={(e) => setStore(e.target.value)} className={selectClass}>
            <option value="">{t('shopping.entry.store.none')}</option>
            {stores.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </div>
      ) : null}
      <fieldset className="flex flex-col gap-2">
        <legend className="pb-2 text-[15px] font-medium">{t('shopping.items.defaultQuantity')}</legend>
        <div className="grid grid-cols-2 gap-3">
          <FormField
            id={`${id}-quantity`}
            label={t('shopping.entry.quantity')}
            inputMode="decimal"
            value={quantity}
            error={quantityError}
            autoComplete="off"
            onChange={(e) => {
              setQuantity(e.target.value);
              setQuantityError(undefined);
            }}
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
        <p className="text-sm text-muted-foreground">{t('shopping.items.defaultQuantityHint')}</p>
      </fieldset>
      <label className="flex min-h-11 cursor-pointer items-center gap-3">
        <Checkbox checked={favorite} onCheckedChange={(v) => setFavorite(v === true)} className={shoppingCheckbox} />
        <span>{t('shopping.entry.favorite')}</span>
      </label>
      <DialogFooter className="gap-2 sm:justify-between">
        <Button type="button" variant="ghost" className="text-destructive" onClick={() => onForget(item)}>
          <Trash2 />
          {t('shopping.items.forget')}
        </Button>
        <div className="flex flex-col-reverse gap-2 sm:flex-row">
          <DialogClose asChild>
            <Button type="button" variant="outline">
              {t('common.cancel')}
            </Button>
          </DialogClose>
          <Button type="submit" disabled={busy}>
            {t('shopping.items.save')}
          </Button>
        </div>
      </DialogFooter>
    </form>
  );
}
