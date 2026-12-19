import { useId, useState, type FormEvent } from 'react';
import { CalendarCheck, Minus, PackageCheck, Trash2 } from 'lucide-react';
import { CategoryField, QuantityUnitFields } from '@/shared/catalog/ItemFields';
import { ITEM_NAME_MAX, nameKey } from '@/shared/catalog/names';
import { SHELF_LIFE_MAX } from '@/shared/catalog/repository';
import type { CategoryRow } from '@/shared/catalog/tables';
import { formatQuantity } from '@/shared/catalog/units';
import { ImagePicker } from '@/shared/files/ImagePicker';
import type { ImageDraft } from '@/shared/files/types';
import type { ShoppingListRow } from '@/modules/shopping/api';
import { effectiveList } from '@/modules/shopping/api';
import { t } from '@/shared/i18n';
import { Button } from '@/shared/ui/button';
import { FormField } from '@/shared/ui/form-field';
import { Label } from '@/shared/ui/label';
import { cn } from '@/shared/lib/utils';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/shared/ui/sheet';
import { addDays, localToday } from '../data/expiry';
import { unitBase } from '@/shared/catalog/units';
import { amountText, suggestedUnit, type MinimumInput } from '../data/minimums';
import { LEFT_FRACTIONS, quantityWithLeft, restAfter, type StockPatch } from '../data/repository';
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
  /** fehlt = Haltbarkeit unverändert; null = unbekannt (gilt für den Artikel) */
  shelfLifeDays?: number | null;
  /** Menge 0 (z. B. nach „Abziehen“): Posten ist aufgebraucht, die übrigen Änderungen am Artikel gelten trotzdem */
  usedUp?: boolean;
  /**
   * „Abziehen“ oder „Noch übrig“ gedrückt (beides speichert sofort): was abgezogen wurde (fehlt bei „Noch übrig“)
   * und was übrig ist, für die Meldung mit Rückgängig
   */
  taken?: { amount?: string; rest: string };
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

/**
 * Wie man bei dieser Einheit verbraucht (Plan 4d, vom Nutzer bestätigt):
 * - 'measure' (g, kg, ml, l): „Davon verbraucht“ mit Umrechnung
 * - 'count' (Stück/ohne, Packung, Dose, Flasche … und eigene Einheiten): Menge mit − und +, „Noch übrig: ¾ ½ ¼“
 */
export function usageKind(unit: string | null): 'measure' | 'count' {
  const dim = unitBase(unit).dim;
  return dim === 'mass' || dim === 'volume' ? 'measure' : 'count';
}

/** „1,5“ oder „1.5“ → 1.5; leer → null; ungültig → undefined. Leerzeichen (auch von Handytastaturen) zählen nicht. */
export function parseStockQuantity(text: string): number | null | undefined {
  const trimmed = text.replace(/\s/g, '');
  if (!trimmed) return null;
  const n = Number(trimmed.replace(',', '.'));
  return Number.isFinite(n) && n > 0 && n <= 100000 ? n : undefined;
}

/** „7“ → 7; leer → null; keine ganze Zahl von 1 bis 3650 → undefined */
export function parseShelfLife(text: string): number | null | undefined {
  const trimmed = text.replace(/\s/g, '');
  if (!trimmed) return null;
  const n = Number(trimmed);
  return Number.isInteger(n) && n >= 1 && n <= SHELF_LIFE_MAX ? n : undefined;
}

/** Menge fürs Eingabefeld: 2.5 → „2,5“ */
function quantityText(n: number): string {
  return String(Math.round(n * 1000) / 1000).replace('.', ',');
}

/** Ist der Lagerort ein Gefrierschrank? (Schneeflocken-Symbol, Entscheidung 2026-12-19) */
export function isFreezer(location: Pick<LocationRow, 'icon'> | null | undefined): boolean {
  return location?.icon === 'freezer';
}

const FRACTION_LABEL: Record<(typeof LEFT_FRACTIONS)[number], string> = { 0.75: '¾', 0.5: '½', 0.25: '¼' };

const sectionHeading = 'pt-2 text-base font-semibold [overflow-wrap:anywhere]';

/**
 * Blatt von unten, aufgebaut wie das Blatt im Einkauf (Wunsch 2026-12-19): oben was zum Artikel gehört
 * (Name, Foto, Menge | Einheit, Notiz, Kategorie), darunter „Im Vorrat“ (Lagerort, Haltbar bis, Im Vorrat seit,
 * Verbrauch, Mindestbestand). Unten Aufgebraucht und Weggeworfen | Speichern.
 * Wird mit `key={view.id}` neu erzeugt, damit die Felder immer zum Posten passen.
 */
export function StockEditSheet({
  view,
  data,
  onClose,
  onSave,
  onUseUp,
  onThrowAway,
}: {
  view: StockView | null;
  data: SheetData;
  onClose: () => void;
  onSave: (view: StockView, patch: StockPatch, changes: ItemChanges) => Promise<void>;
  onUseUp: (view: StockView) => void;
  onThrowAway: (view: StockView) => void;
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
        {view ? (
          <EditForm key={view.id} view={view} data={data} onSave={onSave} onUseUp={onUseUp} onThrowAway={onThrowAway} />
        ) : null}
      </SheetContent>
    </Sheet>
  );
}

function EditForm({
  view,
  data,
  onSave,
  onUseUp,
  onThrowAway,
}: {
  view: StockView;
  data: SheetData;
  onSave: (view: StockView, patch: StockPatch, changes: ItemChanges) => Promise<void>;
  onUseUp: (view: StockView) => void;
  onThrowAway: (view: StockView) => void;
}) {
  const { locations, categories, lists, minimums, stock } = data;
  const id = useId();
  const [busy, setBusy] = useState(false);

  // ---- Artikel (gilt auch im Einkauf) ----
  const [name, setName] = useState(view.name);
  const [nameError, setNameError] = useState<string | undefined>();
  const [image, setImage] = useState<ImageDraft>({ kind: 'keep' });
  // Nur speichern, wenn die Auswahl sich ändert
  const [initialCategory] = useState(() =>
    view.categoryId && categories.some((c) => c.id === view.categoryId) ? view.categoryId : '',
  );
  const [categoryId, setCategoryId] = useState(initialCategory);
  const [initialShelfLife] = useState(() => (view.shelfLifeDays ? String(view.shelfLifeDays) : ''));
  const [shelfLife, setShelfLife] = useState(initialShelfLife);
  const [shelfError, setShelfError] = useState<string | undefined>();
  // Mindestbestand gehört ebenfalls zum Artikel (alle Posten zusammen)
  const [minimum] = useState(() => minimums.find((m) => m.item_id === view.itemId) ?? null);
  const itemStock = stock.filter((s) => s.item_id === view.itemId);
  const [initialDraft] = useState(() => initialMinimumDraft(minimum, lists, suggestedUnit(itemStock)));
  const [draft, setDraft] = useState(initialDraft);
  const [minError, setMinError] = useState<string | undefined>();
  const missingList = targetListMissing(minimum, lists) ? (effectiveList(lists, null)?.name ?? null) : null;

  // ---- Posten ----
  const [quantity, setQuantity] = useState(view.quantity == null ? '' : quantityText(view.quantity));
  const [unit, setUnit] = useState(view.unit ?? '');
  const [error, setError] = useState<string | undefined>();
  const [note, setNote] = useState(view.note ?? '');
  // Nur einen noch vorhandenen Lagerort vorbelegen; sonst „Ohne Lagerort“ (passt zur Anzeige).
  // Gespeichert wird der Ort nur, wenn die Auswahl davon abweicht (ein gelöschter Ort wird nicht still überschrieben).
  const [initialLocation] = useState(() =>
    view.location_id && locations.some((l) => l.id === view.location_id) ? view.location_id : '',
  );
  const [locationId, setLocationId] = useState(initialLocation);
  const [expiresOn, setExpiresOn] = useState(view.expires_on ?? '');
  const [dateError, setDateError] = useState<string | undefined>();
  const [storedOn, setStoredOn] = useState(view.storedOn);
  const [storedError, setStoredError] = useState<string | undefined>();
  // Verbrauch: hängt von der gerade gewählten Einheit ab
  const stockUnit = unit && unit !== 'Stück' ? unit : null;
  const kind = usageKind(stockUnit);
  const current = parseStockQuantity(quantity);
  const takeUnits = subtractUnits(stockUnit);
  const [takeQuantity, setTakeQuantity] = useState('');
  const [takeUnitChoice, setTakeUnit] = useState<string>(takeUnits[0] ?? '');
  // Passt die gewählte Einheit nicht mehr (Einheit oben geändert), die erste passende nehmen
  const takeUnit = takeUnits.includes(takeUnitChoice || null) ? takeUnitChoice : (takeUnits[0] ?? '');
  const [takeError, setTakeError] = useState<string | undefined>();
  const freezer = isFreezer(locations.find((l) => l.id === locationId));

  // „Abziehen“ zieht sofort ab und speichert dabei alles andere im Blatt mit (nichts geht verloren)
  function subtract() {
    if (busy) return;
    const result = computeSubtraction(quantity, stockUnit, takeQuantity, takeUnit || null);
    if ('error' in result) {
      setTakeError(t(result.error === 'take' ? 'pantry.stock.takeInvalid' : 'pantry.stock.quantityInvalid'));
      return;
    }
    void save(quantityText(result.rest), {
      amount: formatQuantity(parseStockQuantity(takeQuantity) ?? null, takeUnit || null),
      rest: formatQuantity(result.rest, stockUnit),
    });
  }

  // „Noch übrig: ½“ gilt für ein angebrochenes Stück und speichert ebenfalls sofort
  function leaveFraction(fraction: number) {
    if (busy || current == null) return;
    const rest = quantityWithLeft(current, fraction);
    if (rest >= current) return;
    void save(quantityText(rest), { rest: formatQuantity(rest, stockUnit) });
  }

  // − und + ändern nur das Feld daneben (gespeichert wird mit „Speichern“, 0 = aufgebraucht)
  function step(delta: 1 | -1) {
    const n = current ?? 0;
    const next = Math.max(0, Math.round((n + delta) * 1000) / 1000);
    setQuantity(quantityText(next));
    setError(undefined);
  }

  function suggestDate() {
    const days = parseShelfLife(shelfLife);
    if (!days) {
      setShelfError(t('pantry.stock.shelfLife.invalid'));
      return;
    }
    const base = /^\d{4}-\d{2}-\d{2}$/.test(storedOn) ? storedOn : localToday();
    setExpiresOn(addDays(base, days));
    setDateError(undefined);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    await save(quantity);
  }

  async function save(quantity: string, taken?: ItemChanges['taken']) {
    if (!nameKey(name)) {
      setNameError(t('validation.required'));
      return;
    }
    // „0“ (z. B. nach „Abziehen“ oder „−“) = aufgebraucht
    const usedUp = /^0+([.,]0*)?$/.test(quantity.trim());
    const parsed = usedUp ? view.quantity : parseStockQuantity(quantity);
    if (parsed === undefined) {
      setError(t('pantry.stock.quantityInvalid'));
      return;
    }
    // Gleiche Grenzen wie die Datenbank (0008, 0010): sonst bliebe die Änderung beim Hochladen hängen
    const date = /^\d{4}-\d{2}-\d{2}$/.test(expiresOn) ? expiresOn : '';
    if (date && (date < '2000-01-01' || date > '2199-12-31')) {
      setDateError(t('pantry.stock.expires.invalid'));
      return;
    }
    const stored = /^\d{4}-\d{2}-\d{2}$/.test(storedOn) ? storedOn : '';
    if (stored && (stored < '2000-01-01' || stored > '2199-12-31')) {
      setStoredError(t('pantry.stock.expires.invalid'));
      return;
    }
    const days = parseShelfLife(shelfLife);
    if (days === undefined) {
      setShelfError(t('pantry.stock.shelfLife.invalid'));
      return;
    }
    const changes: ItemChanges = {};
    if (name.trim() !== view.name) changes.name = name;
    if (usedUp) changes.usedUp = true;
    if (taken) changes.taken = taken;
    if (image.kind !== 'keep') changes.image = image;
    if (categoryId !== initialCategory) changes.categoryId = categoryId || null;
    if (shelfLife.trim() !== initialShelfLife) changes.shelfLifeDays = days;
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
      unit: stockUnit,
      expires_on: date || null,
      note: note.trim() || null,
      ...(locationId !== initialLocation ? { location_id: locationId || null } : {}),
      // Ältere Posten haben kein Datum (es wird das Anlegedatum gezeigt): nur bei einer echten Änderung schreiben
      ...(storedOn !== view.storedOn ? { stored_on: stored || null } : {}),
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

      <QuantityUnitFields
        id={id}
        quantity={quantity}
        onQuantity={(value) => {
          setQuantity(value);
          setError(undefined);
        }}
        unit={unit}
        onUnit={setUnit}
        error={error}
        withPiece={false}
        labels={{
          quantity: t('pantry.stock.quantity'),
          unit: t('pantry.stock.unit'),
          unitNone: t('pantry.stock.unit.none'),
        }}
        onStep={kind === 'count' ? step : undefined}
        canDecrease={Boolean(current)}
      />

      {current != null && kind === 'measure' ? (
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
              className={cn(selectClass, 'w-24 min-w-0 flex-1 bg-card')}
            />
            <select
              value={takeUnit}
              onChange={(e) => setTakeUnit(e.target.value)}
              aria-label={t('pantry.stock.takeUnit')}
              className={cn(selectClass, 'w-auto bg-card')}
            >
              {takeUnits.map((u) => (
                <option key={u ?? ''} value={u ?? ''}>
                  {u}
                </option>
              ))}
            </select>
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

      {current != null && kind === 'count' ? (
        <div role="group" aria-labelledby={`${id}-left`} className="flex flex-col gap-2 rounded-xl bg-muted/60 p-3">
          <p id={`${id}-left`} className="text-[15px] font-medium">
            {t('pantry.stock.left')}
          </p>
          <div className="flex flex-wrap gap-2">
            {LEFT_FRACTIONS.map((f) => (
              <Button
                key={f}
                type="button"
                variant="outline"
                className="h-11 min-w-14 bg-card text-lg"
                disabled={busy || current == null || quantityWithLeft(current, f) >= current}
                aria-label={t('pantry.stock.leftAria', { fraction: FRACTION_LABEL[f] })}
                onClick={() => leaveFraction(f)}
              >
                {FRACTION_LABEL[f]}
              </Button>
            ))}
          </div>
          <p className="text-sm text-muted-foreground">{t('pantry.stock.leftHint')}</p>
        </div>
      ) : null}

      <FormField
        id={`${id}-note`}
        label={t('pantry.stock.note')}
        placeholder={t('pantry.stock.notePlaceholder')}
        value={note}
        maxLength={STOCK_NOTE_MAX}
        onChange={(e) => setNote(e.target.value)}
        autoComplete="off"
      />

      <CategoryField
        id={id}
        value={categoryId}
        onChange={setCategoryId}
        categories={categories}
        label={t('pantry.stock.category')}
        hint={t('pantry.stock.categoryHint')}
      />

      <h3 className={sectionHeading}>{t('pantry.stock.section')}</h3>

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
            className={cn(selectClass, 'min-w-0 flex-1')}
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
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <Label htmlFor={`${id}-shelf`} className="text-[15px] font-normal">
            {t('pantry.stock.shelfLife.before')}
          </Label>
          <input
            id={`${id}-shelf`}
            inputMode="numeric"
            value={shelfLife}
            onChange={(e) => {
              setShelfLife(e.target.value);
              setShelfError(undefined);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                suggestDate();
              }
            }}
            aria-invalid={shelfError ? true : undefined}
            aria-describedby={`${id}-shelf-days ${shelfError ? `${id}-shelf-error` : `${id}-shelf-hint`}`}
            autoComplete="off"
            className={cn(selectClass, 'w-20 text-center tabular-nums')}
          />
          <span id={`${id}-shelf-days`} className="text-[15px]">
            {t('pantry.stock.shelfLife.after')}
          </span>
          <Button type="button" variant="outline" className="h-11" disabled={!shelfLife.trim()} onClick={suggestDate}>
            <CalendarCheck />
            {t('pantry.stock.shelfLife.suggest')}
          </Button>
        </div>
        {shelfError ? (
          <p id={`${id}-shelf-error`} className="text-sm text-destructive">
            {shelfError}
          </p>
        ) : (
          <p id={`${id}-shelf-hint`} className="text-sm text-muted-foreground">
            {t('pantry.stock.shelfLife.hint')}
          </p>
        )}
      </div>

      <div className="flex flex-col gap-2">
        <Label htmlFor={`${id}-stored`} className="text-[15px]">
          {freezer ? t('pantry.stock.frozenOn') : t('pantry.stock.storedOn')}
        </Label>
        <input
          id={`${id}-stored`}
          type="date"
          value={storedOn}
          min="2000-01-01"
          max="2199-12-31"
          onChange={(e) => {
            setStoredOn(e.target.value);
            setStoredError(undefined);
          }}
          aria-invalid={storedError ? true : undefined}
          aria-describedby={storedError ? `${id}-stored-error` : undefined}
          className={selectClass}
        />
        {storedError ? (
          <p id={`${id}-stored-error`} className="text-sm text-destructive">
            {storedError}
          </p>
        ) : null}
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
        isNew={!minimum}
        stockUnits={[
          { unit: stockUnit, hasQuantity: current != null },
          ...itemStock.filter((s) => s.id !== view.id && !s.deleted_at).map((s) => ({ unit: s.unit, hasQuantity: s.quantity != null })),
        ]}
      />

      <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-between">
        <div className="flex flex-col-reverse gap-2 sm:flex-row">
          <Button type="button" variant="ghost" onClick={() => onUseUp(view)}>
            <PackageCheck />
            {t('pantry.stock.useUp')}
          </Button>
          <Button type="button" variant="ghost" className="text-destructive" onClick={() => onThrowAway(view)}>
            <Trash2 />
            {t('pantry.stock.throwAway')}
          </Button>
        </div>
        <Button type="submit" disabled={busy}>
          {t('pantry.stock.save')}
        </Button>
      </div>
    </form>
  );
}
