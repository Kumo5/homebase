import { useId, useState, type FormEvent } from 'react';
import { Minus, PackageCheck } from 'lucide-react';
import { ITEM_NAME_MAX } from '@/shared/catalog/names';
import { ImagePicker } from '@/shared/files/ImagePicker';
import type { ImageDraft } from '@/shared/files/types';
import type { CategoryRow } from '@/shared/catalog/tables';
import { formatQuantity, UNITS } from '@/shared/catalog/units';
import type { ShoppingListRow } from '@/modules/shopping/api';
import { effectiveList } from '@/modules/shopping/api';
import { t } from '@/shared/i18n';
import { Button } from '@/shared/ui/button';
import { FormField } from '@/shared/ui/form-field';
import { Label } from '@/shared/ui/label';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/shared/ui/sheet';
import { amountText, suggestedUnit, unitBase, type MinimumInput } from '../data/minimums';
import { restAfter, type StockPatch } from '../data/repository';
import { nameKey } from '@/shared/catalog/names';
import { STOCK_NOTE_MAX, type LocationRow, type MinimumRow, type StockRow } from '../data/tables';
import type { StockView } from '../data/views';
import { initialMinimumDraft, MinimumFields, minimumFromDraft, selectClass, targetListMissing } from './MinimumFields';

/** Was das Blatt außer dem Posten noch braucht (alles schon gefiltert nach aktivem Haushalt) */
export type SheetData = {
  locations: readonly LocationRow[];
  categories: readonly CategoryRow[];
  lists: readonly ShoppingListRow[];
  minimums: readonly MinimumRow[];
  stock: readonly StockRow[];
};

/** Änderungen am Artikel, die das Blatt mitbringt (nur was sich wirklich geändert hat) */
export type ItemChanges = {
  /** fehlt = Kategorie unverändert; null = ohne Kategorie */
  categoryId?: string | null;
  /** fehlt = Mindestbestand unverändert */
  minimum?: { kind: 'set'; input: MinimumInput } | { kind: 'remove' };
  /** fehlt = Name unverändert; sonst der neue Name (Umbenennen = Umzug wie im Einkauf) */
  name?: string;
  /** Artikelfoto (gilt auch im Einkauf) */
  image?: ImageDraft;
  /** Menge 0 (z. B. nach „Abziehen“): Posten ist aufgebraucht, die übrigen Änderungen am Artikel gelten trotzdem */
  usedUp?: boolean;
  /** „Abziehen“ gedrückt: was abgezogen wurde und was übrig ist (für Meldung mit Rückgängig) */
  taken?: { amount: string; rest: string };
};

/**
 * „Davon verbraucht“: Rest nach dem Abziehen aus den Texten des Blatts. Komma und Punkt gehen beide; umgerechnet
 * wird g↔kg und ml↔l. Fehler: ungültige Zahl oder unpassende Einheit.
 */
export function computeSubtraction(
  quantityText: string,
  unit: string | null,
  takeText: string,
  takeUnit: string | null,
): { rest: number } | { error: 'take' | 'quantity' } {
  const take = parseStockQuantity(takeText);
  if (take == null) return { error: 'take' };
  const current = parseStockQuantity(quantityText);
  if (current == null) return { error: 'quantity' };
  const rest = restAfter({ quantity: current, unit }, take, takeUnit);
  return rest === null ? { error: 'take' } : { rest };
}

/** Einheiten, in denen man von einem Posten etwas abziehen kann: bei g/kg und ml/l beide, sonst nur die eigene */
export function subtractUnits(unit: string | null): (string | null)[] {
  const dim = unitBase(unit).dim;
  if (dim === 'mass') return ['g', 'kg'];
  if (dim === 'volume') return ['ml', 'l'];
  return [unit];
}

/** „1,5“ oder „1.5“ → 1.5; leer → null; ungültig → undefined. Leerzeichen (auch von Handytastaturen) zählen nicht. */
export function parseStockQuantity(text: string): number | null | undefined {
  const trimmed = text.replace(/\s/g, '');
  if (!trimmed) return null;
  const n = Number(trimmed.replace(',', '.'));
  return Number.isFinite(n) && n > 0 && n <= 100000 ? n : undefined;
}

/**
 * Blatt von unten: Menge, Einheit, Lagerort, Ablaufdatum, Notiz; „Aufgebraucht“.
 * Wird mit `key={view.id}` neu erzeugt, damit die Felder immer zum Posten passen.
 */
export function StockEditSheet({
  view,
  data,
  onClose,
  onSave,
  onUseUp,
}: {
  view: StockView | null;
  data: SheetData;
  onClose: () => void;
  onSave: (view: StockView, patch: StockPatch, changes: ItemChanges) => Promise<void>;
  onUseUp: (view: StockView) => void;
}) {
  return (
    <Sheet open={view !== null} onOpenChange={(open) => !open && onClose()}>
      <SheetContent
        side="bottom"
        // Nicht gleich ins Mengenfeld springen: auf dem Handy würde sonst sofort die Tastatur das Blatt verdecken
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          (event.currentTarget as HTMLElement | null)?.focus();
        }}
        className="mx-auto max-h-[92dvh] w-full max-w-lg overflow-y-auto sm:rounded-b-none"
      >
        {view ? <EditForm key={view.id} view={view} data={data} onSave={onSave} onUseUp={onUseUp} /> : null}
      </SheetContent>
    </Sheet>
  );
}

function EditForm({
  view,
  data,
  onSave,
  onUseUp,
}: {
  view: StockView;
  data: SheetData;
  onSave: (view: StockView, patch: StockPatch, changes: ItemChanges) => Promise<void>;
  onUseUp: (view: StockView) => void;
}) {
  const { locations, categories, lists, minimums, stock } = data;
  const id = useId();
  // Kategorie gehört zum Artikel (gilt auch im Einkauf). Nur speichern, wenn die Auswahl sich ändert.
  const [initialCategory] = useState(() =>
    view.categoryId && categories.some((c) => c.id === view.categoryId) ? view.categoryId : '',
  );
  const [categoryId, setCategoryId] = useState(initialCategory);
  // Mindestbestand gehört ebenfalls zum Artikel (alle Posten zusammen)
  const [minimum] = useState(() => minimums.find((m) => m.item_id === view.itemId) ?? null);
  const itemStock = stock.filter((s) => s.item_id === view.itemId);
  const [initialDraft] = useState(() => initialMinimumDraft(minimum, lists, suggestedUnit(itemStock)));
  const [draft, setDraft] = useState(initialDraft);
  const [minError, setMinError] = useState<string | undefined>();
  const missingList = targetListMissing(minimum, lists) ? (effectiveList(lists, null)?.name ?? null) : null;
  const [quantity, setQuantity] = useState(view.quantity == null ? '' : String(view.quantity).replace('.', ','));
  const [unit, setUnit] = useState(view.unit ?? '');
  // Nur einen noch vorhandenen Lagerort vorbelegen; sonst „Ohne Lagerort“ (passt zur Anzeige).
  // Gespeichert wird der Ort nur, wenn die Auswahl davon abweicht (ein gelöschter Ort wird nicht still überschrieben).
  const [initialLocation] = useState(() =>
    view.location_id && locations.some((l) => l.id === view.location_id) ? view.location_id : '',
  );
  const [locationId, setLocationId] = useState(initialLocation);
  const [expiresOn, setExpiresOn] = useState(view.expires_on ?? '');
  const [note, setNote] = useState(view.note ?? '');
  const [error, setError] = useState<string | undefined>();
  const [dateError, setDateError] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState(view.name);
  const [nameError, setNameError] = useState<string | undefined>();
  const [image, setImage] = useState<ImageDraft>({ kind: 'keep' });
  // Teilmenge abziehen: nur bei einem Posten mit Menge
  const takeUnits = subtractUnits(view.unit);
  const [takeQuantity, setTakeQuantity] = useState('');
  const [takeUnit, setTakeUnit] = useState<string>(takeUnits[0] ?? '');
  const [takeError, setTakeError] = useState<string | undefined>();

  // „Abziehen“ rechnet nur das Mengenfeld um; gespeichert wird zusammen mit allem anderen (nichts geht verloren)
  // „Abziehen“ zieht sofort ab und speichert dabei alles andere im Blatt mit (nichts geht verloren)
  function subtract() {
    if (busy) return;
    const stockUnit = unit && unit !== 'Stück' ? unit : null;
    const result = computeSubtraction(quantity, stockUnit, takeQuantity, takeUnit || null);
    if ('error' in result) {
      setTakeError(t(result.error === 'take' ? 'pantry.stock.takeInvalid' : 'pantry.stock.quantityInvalid'));
      return;
    }
    const restText = String(result.rest).replace('.', ',');
    void save(restText, {
      amount: formatQuantity(parseStockQuantity(takeQuantity) ?? null, takeUnit || null),
      rest: formatQuantity(result.rest, stockUnit),
    });
  }

  // Eine Einheit, die nicht (mehr) in der Liste steht, trotzdem anzeigen statt still zu verlieren
  const unitOptions = UNITS.map((u) => u.value as string).filter((u) => u !== 'Stück');
  if (unit && !unitOptions.includes(unit)) unitOptions.push(unit);

  async function submit(event: FormEvent) {
    event.preventDefault();
    await save(quantity);
  }

  async function save(quantity: string, taken?: ItemChanges['taken']) {
    if (!nameKey(name)) {
      setNameError(t('validation.required'));
      return;
    }
    // „0“ (z. B. nach „Abziehen“) = aufgebraucht
    const usedUp = /^0+([.,]0*)?$/.test(quantity.trim());
    const parsed = usedUp ? view.quantity : parseStockQuantity(quantity);
    if (parsed === undefined) {
      setError(t('pantry.stock.quantityInvalid'));
      return;
    }
    const date = /^\d{4}-\d{2}-\d{2}$/.test(expiresOn) ? expiresOn : '';
    // Gleiche Grenzen wie die Datenbank (0008_vorrat): sonst bliebe die Änderung beim Hochladen hängen
    if (date && (date < '2000-01-01' || date > '2199-12-31')) {
      setDateError(t('pantry.stock.expires.invalid'));
      return;
    }
    const changes: ItemChanges = {};
    if (name.trim() !== view.name) changes.name = name;
    if (usedUp) changes.usedUp = true;
    if (taken) changes.taken = taken;
    if (image.kind !== 'keep') changes.image = image;
    if (categoryId !== initialCategory) changes.categoryId = categoryId || null;
    if (draft.enabled) {
      const input = minimumFromDraft(draft);
      if (!input) {
        setMinError(t('pantry.stock.quantityInvalid'));
        return;
      }
      // Speichern, wenn neu oder geändert; eine gelöschte Ziel-Liste wird dabei durch die angezeigte ersetzt
      const changed =
        !minimum ||
        missingList !== null ||
        draft.quantity !== initialDraft.quantity ||
        draft.unit !== initialDraft.unit ||
        draft.listId !== initialDraft.listId;
      if (changed) changes.minimum = { kind: 'set', input };
    } else if (minimum) {
      changes.minimum = { kind: 'remove' };
    }
    const patch: StockPatch = {
      quantity: parsed,
      // „Stück“ wird wie in der Schnelleingabe als „ohne Einheit“ gespeichert (eine Schreibweise für 4b)
      unit: unit && unit !== 'Stück' ? unit : null,
      expires_on: date || null,
      note: note.trim() || null,
      ...(locationId !== initialLocation ? { location_id: locationId || null } : {}),
    };
    setBusy(true);
    try {
      await onSave(view, patch, changes);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-5 px-4 pb-4">
      <SheetHeader className="px-0 pb-0">
        <SheetTitle className="text-[19px] font-semibold [overflow-wrap:anywhere]">{view.name}</SheetTitle>
        <SheetDescription>{t('pantry.stock.editTitle')}</SheetDescription>
      </SheetHeader>

      <div className="grid grid-cols-2 gap-3">
        <FormField
          id={`${id}-quantity`}
          label={t('pantry.stock.quantity')}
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
            {t('pantry.stock.unit')}
          </Label>
          <select id={`${id}-unit`} value={unit} onChange={(e) => setUnit(e.target.value)} className={selectClass}>
            <option value="">{t('pantry.stock.unit.none')}</option>
            {unitOptions.map((u) => (
              <option key={u} value={u}>
                {u}
              </option>
            ))}
          </select>
        </div>
      </div>

      {view.quantity != null ? (
        <div className="flex flex-col gap-2 rounded-xl bg-muted/60 p-3">
          <Label htmlFor={`${id}-take`} className="text-[15px]">
            {t('pantry.stock.take')}
          </Label>
          <div className="flex flex-wrap gap-2">
            <input
              id={`${id}-take`}
              inputMode="decimal"
              value={takeQuantity}
              placeholder={t('pantry.stock.takePlaceholder')}
              onChange={(e) => {
                setTakeQuantity(e.target.value);
                setTakeError(undefined);
              }}
              onKeyDown={(e) => {
                // Eingabetaste zieht ab, statt das ganze Blatt zu speichern
                if (e.key === 'Enter') {
                  e.preventDefault();
                  subtract();
                }
              }}
              aria-invalid={takeError ? true : undefined}
              aria-describedby={takeError ? `${id}-take-error` : `${id}-take-hint`}
              autoComplete="off"
              className={`${selectClass} w-24 min-w-0 flex-1 bg-card`}
            />
            {takeUnits.length > 1 ? (
              <select
                value={takeUnit}
                onChange={(e) => setTakeUnit(e.target.value)}
                aria-label={t('pantry.stock.takeUnit')}
                className={`${selectClass} w-auto bg-card`}
              >
                {takeUnits.map((u) => (
                  <option key={u ?? ''} value={u ?? ''}>
                    {u}
                  </option>
                ))}
              </select>
            ) : view.unit ? (
              <span className="flex h-11 items-center px-1 text-[15px] text-muted-foreground">{view.unit}</span>
            ) : null}
            <Button type="button" variant="outline" className="h-11 bg-card" disabled={busy} onClick={subtract}>
              <Minus />
              {t('pantry.stock.takeSubmit')}
            </Button>
          </div>
          {takeError ? (
            <p id={`${id}-take-error`} className="text-sm text-destructive">
              {takeError}
            </p>
          ) : (
            <p id={`${id}-take-hint`} className="text-sm text-muted-foreground">
              {t('pantry.stock.takeHint')}
            </p>
          )}
        </div>
      ) : null}

      <div className="flex flex-col gap-2">
        <Label htmlFor={`${id}-location`} className="text-[15px]">
          {t('pantry.stock.location')}
        </Label>
        <select id={`${id}-location`} value={locationId} onChange={(e) => setLocationId(e.target.value)} className={selectClass}>
          <option value="">{t('pantry.location.none')}</option>
          {locations.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
        </select>
      </div>

      <div className="flex flex-col gap-2">
        <Label htmlFor={`${id}-expires`} className="text-[15px]">
          {t('pantry.stock.expires')}
        </Label>
        <div className="flex gap-2">
          <input
            id={`${id}-expires`}
            type="date"
            value={expiresOn}
            min="2000-01-01"
            max="2199-12-31"
            onChange={(e) => {
              setExpiresOn(e.target.value);
              setDateError(undefined);
            }}
            aria-invalid={dateError ? true : undefined}
            aria-describedby={dateError ? `${id}-expires-error` : `${id}-expires-hint`}
            className={`${selectClass} min-w-0 flex-1`}
          />
          {expiresOn ? (
            <Button type="button" variant="outline" className="h-11" onClick={() => setExpiresOn('')}>
              {t('pantry.stock.expires.clear')}
            </Button>
          ) : null}
        </div>
        {dateError ? (
          <p id={`${id}-expires-error`} className="text-sm text-destructive">
            {dateError}
          </p>
        ) : null}
        <p id={`${id}-expires-hint`} className="text-sm text-muted-foreground">
          {t('pantry.stock.expires.hint')}
        </p>
      </div>

      <FormField
        id={`${id}-note`}
        label={t('pantry.stock.note')}
        placeholder={t('pantry.stock.notePlaceholder')}
        value={note}
        maxLength={STOCK_NOTE_MAX}
        onChange={(e) => setNote(e.target.value)}
        autoComplete="off"
      />

      <h3 className="-mb-2 pt-1 text-sm font-semibold text-muted-foreground [overflow-wrap:anywhere]">
        {t('pantry.stock.itemSection', { name: view.name })}
      </h3>

      <FormField
        id={`${id}-name`}
        label={t('pantry.stock.name')}
        hint={t('pantry.stock.nameHint')}
        value={name}
        maxLength={ITEM_NAME_MAX}
        autoComplete="off"
        error={nameError}
        onChange={(e) => {
          setName(e.target.value);
          setNameError(undefined);
        }}
      />

      <ImagePicker id={`${id}-image`} currentPath={view.imagePath} draft={image} onChange={setImage} />

      <div className="flex flex-col gap-2">
        <Label htmlFor={`${id}-category`} className="text-[15px]">
          {t('pantry.stock.category')}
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
          {t('pantry.stock.categoryHint')}
        </p>
      </div>

      <MinimumFields
        id={id}
        draft={draft}
        onChange={(next) => {
          setDraft(next);
          setMinError(undefined);
        }}
        lists={lists}
        counted={minimum ? amountText(itemStock, minimum) : null}
        missingListHint={missingList}
        error={minError}
      />

      <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-between">
        <Button type="button" variant="ghost" onClick={() => onUseUp(view)}>
          <PackageCheck />
          {t('pantry.stock.useUp')}
        </Button>
        <Button type="submit" disabled={busy}>
          {t('pantry.stock.save')}
        </Button>
      </div>
    </form>
  );
}
