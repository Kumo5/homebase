import { useId, useState, type FormEvent } from 'react';
import { PackageCheck } from 'lucide-react';
import { UNITS } from '@/shared/catalog/units';
import { t } from '@/shared/i18n';
import { Button } from '@/shared/ui/button';
import { FormField } from '@/shared/ui/form-field';
import { Label } from '@/shared/ui/label';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/shared/ui/sheet';
import type { StockPatch } from '../data/repository';
import { STOCK_NOTE_MAX, type LocationRow } from '../data/tables';
import type { StockView } from '../data/views';

const selectClass =
  'h-11 w-full rounded-lg border border-input bg-card px-3 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50';

/** „1,5“ → 1.5; leer → null; ungültig → undefined */
export function parseStockQuantity(text: string): number | null | undefined {
  const trimmed = text.trim();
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
  locations,
  onClose,
  onSave,
  onUseUp,
}: {
  view: StockView | null;
  locations: readonly LocationRow[];
  onClose: () => void;
  onSave: (view: StockView, patch: StockPatch) => Promise<void>;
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
        {view ? <EditForm key={view.id} view={view} locations={locations} onSave={onSave} onUseUp={onUseUp} /> : null}
      </SheetContent>
    </Sheet>
  );
}

function EditForm({
  view,
  locations,
  onSave,
  onUseUp,
}: {
  view: StockView;
  locations: readonly LocationRow[];
  onSave: (view: StockView, patch: StockPatch) => Promise<void>;
  onUseUp: (view: StockView) => void;
}) {
  const id = useId();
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

  // Eine Einheit, die nicht (mehr) in der Liste steht, trotzdem anzeigen statt still zu verlieren
  const unitOptions = UNITS.map((u) => u.value as string).filter((u) => u !== 'Stück');
  if (unit && !unitOptions.includes(unit)) unitOptions.push(unit);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const parsed = parseStockQuantity(quantity);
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
      await onSave(view, patch);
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
