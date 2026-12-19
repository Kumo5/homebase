import { selectClass } from '@/shared/catalog/ItemFields';
import { UNITS } from '@/shared/catalog/units';
import { t } from '@/shared/i18n';
import { Button } from '@/shared/ui/button';
import { Checkbox } from '@/shared/ui/checkbox';
import { FormField } from '@/shared/ui/form-field';
import { Label } from '@/shared/ui/label';
import type { ShoppingListRow } from '@/modules/shopping/api';
import { effectiveList } from '@/modules/shopping/api';
import { minimumUnitFor, mismatchedUnit, type StockUnit } from '../data/minimums';
import type { MinimumRow } from '../data/tables';

// Gleiche Auswahlfelder wie überall in den Blättern (gemeinsamer Baustein)
export { selectClass };

/** Formularzustand „Mindestbestand“ (Texte, wie getippt) */
export type MinimumDraft = { enabled: boolean; quantity: string; unit: string; listId: string };

/**
 * Startwerte: vorhandener Mindestbestand oder (neu) die vorgeschlagene Einheit. Die Ziel-Liste ist die gültige:
 * Gibt es die gespeicherte nicht mehr, steht hier die erste Liste (Wunsch des Nutzers, 2026-12-17).
 */
export function initialMinimumDraft(
  minimum: MinimumRow | null,
  lists: readonly ShoppingListRow[],
  suggestedUnit: string | null,
): MinimumDraft {
  return {
    enabled: Boolean(minimum),
    quantity: minimum ? String(minimum.quantity).replace('.', ',') : '1',
    unit: minimum ? (minimum.unit ?? '') : (suggestedUnit ?? ''),
    listId: effectiveList(lists, minimum?.target_list_id)?.id ?? '',
  };
}

/** Wurde die gespeicherte Ziel-Liste gelöscht? (Dann zeigt das Blatt einen Hinweis.) */
export function targetListMissing(minimum: MinimumRow | null, lists: readonly ShoppingListRow[]): boolean {
  return Boolean(minimum?.target_list_id) && !lists.some((l) => l.id === minimum!.target_list_id && !l.deleted_at);
}

/**
 * Felder „Mindestbestand“: Schalter, Menge, Einheit, Ziel-Liste. Darunter, was gerade zählt („Im Vorrat: 0,5 kg
 * von 1 kg“) und ggf. der Hinweis, dass die Ziel-Liste gelöscht wurde und die erste Liste gilt.
 */
export function MinimumFields({
  id,
  draft,
  onChange,
  lists,
  counted,
  missingListHint,
  error,
  stockUnits = [],
  isNew = false,
}: {
  id: string;
  draft: MinimumDraft;
  onChange: (next: MinimumDraft) => void;
  lists: readonly ShoppingListRow[];
  /** „0,5 kg von 1 kg“ – nur bei gespeichertem Mindestbestand */
  counted?: { have: string; need: string } | null;
  /** Name der Liste, die statt der gelöschten gilt */
  missingListHint?: string | null;
  error?: string;
  /** Einheiten der Posten dieses Artikels (null = ohne Einheit bzw. ohne Menge) */
  stockUnits?: readonly StockUnit[];
  /** Noch kein Mindestbestand gespeichert: beim Einschalten die Einheit der Posten übernehmen */
  isNew?: boolean;
}) {
  const unitOptions = UNITS.map((u) => u.value as string).filter((u) => u !== 'Stück');
  if (draft.unit && !unitOptions.includes(draft.unit)) unitOptions.push(draft.unit);
  const mismatch = draft.enabled ? mismatchedUnit(draft.unit || null, stockUnits) : undefined;
  const unitName = (u: string | null) => u || t('pantry.stock.unit.none');

  return (
    <fieldset className="flex flex-col gap-3 rounded-xl border border-border p-3">
      <legend className="px-1 text-[15px] font-medium">{t('pantry.minimum.title')}</legend>
      <label className="flex min-h-11 cursor-pointer items-center gap-3">
        <Checkbox
          checked={draft.enabled}
          onCheckedChange={(v) => {
            const enabled = v === true;
            // Neu eingeschaltet: Einheit passend zum Posten (Wunsch 2026-12-20)
            const unit = enabled && isNew && stockUnits.length ? (minimumUnitFor(stockUnits[0]?.unit ?? null) ?? '') : draft.unit;
            onChange({ ...draft, enabled, unit });
          }}
        />
        <span>{t('pantry.minimum.enable')}</span>
      </label>
      {draft.enabled ? (
        <>
          <div className="grid grid-cols-2 gap-3">
            <FormField
              id={`${id}-min-quantity`}
              label={t('pantry.minimum.quantity')}
              inputMode="decimal"
              value={draft.quantity}
              onChange={(e) => onChange({ ...draft, quantity: e.target.value })}
              error={error}
              autoComplete="off"
            />
            <div className="flex flex-col gap-2">
              <Label htmlFor={`${id}-min-unit`} className="text-[15px]">
                {t('pantry.stock.unit')}
              </Label>
              <select
                id={`${id}-min-unit`}
                value={draft.unit}
                onChange={(e) => onChange({ ...draft, unit: e.target.value })}
                aria-describedby={mismatch !== undefined ? `${id}-min-mismatch` : undefined}
                className={selectClass}
              >
                <option value="">{t('pantry.stock.unit.none')}</option>
                {unitOptions.map((u) => (
                  <option key={u} value={u}>
                    {u}
                  </option>
                ))}
              </select>
            </div>
          </div>
          {mismatch !== undefined ? (
            <div id={`${id}-min-mismatch`} role="status" className="flex flex-col gap-2 rounded-lg border border-prio-orange p-3">
              <p className="text-sm font-medium text-prio-orange">
                {mismatch.hasQuantity
                  ? t('pantry.minimum.mismatch', { stock: unitName(mismatch.unit), minimum: unitName(draft.unit || null) })
                  : t('pantry.minimum.mismatchNoQuantity', { minimum: unitName(draft.unit || null) })}
              </p>
              {mismatch.hasQuantity ? (
                <Button
                  type="button"
                  variant="outline"
                  className="h-11 self-start"
                  onClick={() => onChange({ ...draft, unit: minimumUnitFor(mismatch.unit) ?? '' })}
                >
                  {t('pantry.minimum.adopt', { unit: unitName(minimumUnitFor(mismatch.unit)) })}
                </Button>
              ) : null}
            </div>
          ) : null}
          <div className="flex flex-col gap-2">
            <Label htmlFor={`${id}-min-list`} className="text-[15px]">
              {t('pantry.minimum.list')}
            </Label>
            <select
              id={`${id}-min-list`}
              value={draft.listId}
              onChange={(e) => onChange({ ...draft, listId: e.target.value })}
              aria-describedby={missingListHint ? `${id}-min-list-hint` : undefined}
              className={selectClass}
            >
              {/* Keine Liste mehr da: beim Nachkaufen wird eine neue erste Liste angelegt */}
              {lists.length === 0 ? <option value="">{t('pantry.minimum.listNew')}</option> : null}
              {lists.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
            {missingListHint ? (
              <p id={`${id}-min-list-hint`} className="text-sm font-medium text-prio-orange">
                {t('pantry.minimum.listMissing', { list: missingListHint })}
              </p>
            ) : null}
          </div>
          {counted ? (
            <p className="text-sm text-muted-foreground">{t('pantry.minimum.counted', counted)}</p>
          ) : null}
          <p className="text-sm text-muted-foreground">{t('pantry.minimum.hint')}</p>
        </>
      ) : null}
    </fieldset>
  );
}

/** Formular → Eingabe für setMinimum; undefined = Menge ungültig */
export function minimumFromDraft(draft: MinimumDraft): { quantity: number; unit: string | null; targetListId: string | null } | undefined {
  const n = Number(draft.quantity.trim().replace(',', '.'));
  if (!draft.quantity.trim() || !Number.isFinite(n) || n <= 0 || n > 100000) return undefined;
  return { quantity: n, unit: draft.unit || null, targetListId: draft.listId || null };
}
