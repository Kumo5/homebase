import { Minus, Plus } from 'lucide-react';
import { t } from '@/shared/i18n';
import { FormField } from '@/shared/ui/form-field';
import { Label } from '@/shared/ui/label';
import { cn } from '@/shared/lib/utils';
import type { CategoryRow } from './tables';
import { UNITS } from './units';

/**
 * Gemeinsame Bausteine der Bearbeiten-Blätter in Einkauf und Vorrat (Wunsch 2026-12-19: beide Blätter gleich
 * aufbauen). Texte, die sich je Modul unterscheiden, kommen als Props.
 */

export const selectClass =
  'h-11 w-full rounded-lg border border-input bg-card px-3 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50';

const stepButton =
  'flex size-11 shrink-0 items-center justify-center rounded-lg border border-input bg-card text-foreground transition-colors hover:bg-muted disabled:pointer-events-none disabled:opacity-50 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none';

/**
 * Einheiten für die Auswahl. `withPiece`: „Stück“ als eigene Wahl (Einkauf); sonst steht „Stück“ für „ohne
 * Einheit“ (Vorrat). Eine Einheit, die nicht (mehr) in der Liste steht, wird trotzdem angezeigt statt still verloren.
 */
export function unitChoices(current: string, withPiece: boolean): string[] {
  const options = UNITS.map((u) => u.value as string).filter((u) => withPiece || u !== 'Stück');
  if (current && !options.includes(current)) options.push(current);
  return options;
}

/** Menge | Einheit nebeneinander. Mit `onStep` gibt es „−“ und „+“ neben der Menge (zählbare Einheiten im Vorrat). */
export function QuantityUnitFields({
  id,
  quantity,
  onQuantity,
  unit,
  onUnit,
  error,
  labels,
  withPiece,
  onStep,
  canDecrease = true,
}: {
  id: string;
  quantity: string;
  onQuantity: (value: string) => void;
  unit: string;
  onUnit: (value: string) => void;
  error?: string;
  labels: { quantity: string; unit: string; unitNone: string };
  withPiece: boolean;
  onStep?: (delta: 1 | -1) => void;
  canDecrease?: boolean;
}) {
  const options = unitChoices(unit, withPiece);
  const unitSelect = (
    <div className="flex flex-col gap-2">
      <Label htmlFor={`${id}-unit`} className="text-[15px]">
        {labels.unit}
      </Label>
      <select id={`${id}-unit`} value={unit} onChange={(e) => onUnit(e.target.value)} className={selectClass}>
        <option value="">{labels.unitNone}</option>
        {options.map((u) => (
          <option key={u} value={u}>
            {u}
          </option>
        ))}
      </select>
    </div>
  );

  if (!onStep) {
    return (
      <div className="grid grid-cols-2 gap-3">
        <FormField
          id={`${id}-quantity`}
          label={labels.quantity}
          inputMode="decimal"
          value={quantity}
          onChange={(e) => onQuantity(e.target.value)}
          error={error}
          autoComplete="off"
        />
        {unitSelect}
      </div>
    );
  }

  const errorId = `${id}-quantity-error`;
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,0.8fr)] gap-3">
      <div className="flex flex-col gap-2">
        <Label htmlFor={`${id}-quantity`} className="text-[15px]">
          {labels.quantity}
        </Label>
        <div className="flex gap-1.5">
          <button
            type="button"
            className={stepButton}
            disabled={!canDecrease}
            onClick={() => onStep(-1)}
            aria-label={t('catalog.quantity.less')}
          >
            <Minus aria-hidden className="size-5" />
          </button>
          <input
            id={`${id}-quantity`}
            inputMode="decimal"
            value={quantity}
            onChange={(e) => onQuantity(e.target.value)}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? errorId : undefined}
            autoComplete="off"
            className={cn(selectClass, 'min-w-0 flex-1 px-2 text-center tabular-nums')}
          />
          <button type="button" className={stepButton} onClick={() => onStep(1)} aria-label={t('catalog.quantity.more')}>
            <Plus aria-hidden className="size-5" />
          </button>
        </div>
        {error ? (
          <p id={errorId} className="text-sm font-medium text-destructive">
            {error}
          </p>
        ) : null}
      </div>
      {unitSelect}
    </div>
  );
}

/** Kategorie des Artikels mit Hinweis darunter */
export function CategoryField({
  id,
  value,
  onChange,
  categories,
  label,
  hint,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  categories: readonly CategoryRow[];
  label: string;
  hint: string;
}) {
  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor={`${id}-category`} className="text-[15px]">
        {label}
      </Label>
      <select
        id={`${id}-category`}
        value={value}
        onChange={(e) => onChange(e.target.value)}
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
        {hint}
      </p>
    </div>
  );
}
