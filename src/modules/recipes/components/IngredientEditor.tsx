import { useId, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, ChevronDown, CircleHelp, Plus, Trash2 } from 'lucide-react';
import { selectClass } from '@/shared/catalog/ItemFields';
import { cleanName, ITEM_NAME_MAX, nameKey } from '@/shared/catalog/names';
import { suggestItems } from '@/shared/catalog/suggest';
import type { ItemRow } from '@/shared/catalog/tables';
import { UNITS } from '@/shared/catalog/units';
import { t } from '@/shared/i18n';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import { FormField } from '@/shared/ui/form-field';
import { Input } from '@/shared/ui/input';
import { Label } from '@/shared/ui/label';
import { amountText, KITCHEN_UNITS } from '../data/amounts';
import { draftIngredient, numberText, openQuestion, parseQuantity, type DraftIngredient } from '../data/draft';
import { parseIngredients, type IngredientLine } from '../data/parseIngredient';
import { matchName } from '../data/similar';
import { INGREDIENT_NOTE_MAX, SECTION_MAX } from '../data/tables';

const UNIT_CHOICES: string[] = [...UNITS.map((u) => u.value as string).filter((u) => u !== 'Stück'), ...KITCHEN_UNITS];

/** Zutaten im Formular: Eingabezeile mit Vorschlägen, darunter jede Zutat zum Aufklappen */
export function IngredientEditor({
  ingredients,
  items,
  checked,
  onChange,
}: {
  ingredients: readonly DraftIngredient[];
  items: readonly ItemRow[];
  /** nach dem ersten Speicher-Versuch: Fehler zeigen */
  checked: boolean;
  onChange: (ingredients: DraftIngredient[]) => void;
}) {
  const [openKey, setOpenKey] = useState<string | null>(null);
  const patch = (key: string, values: Partial<DraftIngredient>) => onChange(ingredients.map((i) => (i.key === key ? { ...i, ...values } : i)));
  const move = (index: number, by: 1 | -1) => {
    const next = [...ingredients];
    const [moved] = next.splice(index, 1);
    next.splice(index + by, 0, moved!);
    onChange(next);
  };

  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-[19px] font-semibold">{t('recipes.ingredients')}</h2>
      {ingredients.length ? (
        <ul className="rounded-2xl border border-border bg-card px-2 py-1">
          {ingredients.map((ingredient, index) => (
            <li key={ingredient.key} className="border-border not-first:border-t">
              {ingredient.section && ingredient.section !== ingredients[index - 1]?.section ? (
                <h3 className="px-2 pt-3 pb-1 font-semibold">{ingredient.section}</h3>
              ) : null}
              <Row
                ingredient={ingredient}
                items={items}
                checked={checked}
                open={openKey === ingredient.key}
                onToggle={() => setOpenKey(openKey === ingredient.key ? null : ingredient.key)}
                onPatch={(values) => patch(ingredient.key, values)}
                onRemove={() => onChange(ingredients.filter((i) => i.key !== ingredient.key))}
                onUp={index > 0 ? () => move(index, -1) : null}
                onDown={index < ingredients.length - 1 ? () => move(index, 1) : null}
              />
            </li>
          ))}
        </ul>
      ) : null}
      <AddLine
        items={items}
        onAdd={(lines, sure) => {
          const section = ingredients.at(-1)?.section ?? null;
          onChange([...ingredients, ...lines.map((line) => ({ ...draftIngredient(line, section), nameChecked: sure }))]);
        }}
      />
    </section>
  );
}

function AddLine({ items, onAdd }: { items: readonly ItemRow[]; onAdd: (lines: IngredientLine[], sure: boolean) => void }) {
  const id = useId();
  const [text, setText] = useState('');
  const lines = useMemo(() => parseIngredients(text), [text]);
  const single = lines.length === 1 ? lines[0]! : null;
  const suggestions = useMemo(() => (single ? suggestItems(items, single.name, 4) : []), [items, single]);

  function add(added: IngredientLine[], sure = false) {
    if (!added.length) return;
    onAdd(added, sure);
    setText('');
    document.getElementById(id)?.focus();
  }

  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor={id} className="text-[15px]">
        {t('recipes.form.add')}
      </Label>
      <div className="flex gap-2">
        <Input
          id={id}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
            // Enter fügt die Zutat hinzu, nicht das Rezept speichern
            e.preventDefault();
            add(lines);
          }}
          placeholder={t('recipes.form.addPlaceholder')}
          autoComplete="off"
          enterKeyHint="done"
          maxLength={200}
          className="h-12 rounded-xl text-base"
        />
        <Button type="button" size="icon-lg" disabled={!lines.length} aria-label={t('recipes.form.add')} onClick={() => add(lines)}>
          <Plus />
        </Button>
      </div>
      {single && suggestions.length ? (
        <ul className="flex flex-wrap gap-2">
          {suggestions.map((item) => (
            <li key={item.id}>
              <button
                type="button"
                onClick={() => add([{ ...single, name: item.name }], true)}
                className="inline-flex min-h-11 items-center rounded-full border border-border bg-card px-4 text-[15px] font-medium transition-colors hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
              >
                {[amountText(single), item.name].filter(Boolean).join(' ')}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function Row({
  ingredient,
  items,
  checked,
  open,
  onToggle,
  onPatch,
  onRemove,
  onUp,
  onDown,
}: {
  ingredient: DraftIngredient;
  items: readonly ItemRow[];
  checked: boolean;
  open: boolean;
  onToggle: () => void;
  onPatch: (values: Partial<DraftIngredient>) => void;
  onRemove: () => void;
  onUp: (() => void) | null;
  onDown: (() => void) | null;
}) {
  const id = useId();
  const quantity = parseQuantity(ingredient.quantity);
  const badAmount = Number.isNaN(quantity);
  const question = openQuestion(ingredient, items);
  const match = useMemo(() => matchName(ingredient.name, items), [ingredient.name, items]);
  const amount = badAmount ? ingredient.quantity : amountText({ quantity, unit: ingredient.unit || null });
  const noName = !cleanName(ingredient.name);
  const units = ingredient.unit && !UNIT_CHOICES.includes(ingredient.unit) ? [...UNIT_CHOICES, ingredient.unit] : UNIT_CHOICES;
  const status = match.kind !== 'known' ? t('recipes.form.newItem') : match.item.is_staple ? t('recipes.form.staple') : null;

  return (
    <div>
      <button
        type="button"
        aria-expanded={open}
        aria-label={t('recipes.form.editIngredient', { name: ingredient.name || t('recipes.form.name') })}
        onClick={onToggle}
        className="flex min-h-13 w-full items-center gap-3 rounded-lg px-2 py-2 text-left transition-colors hover:bg-muted/60 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
      >
        <span className="min-w-0 flex-1">
          <span className={cn('block [overflow-wrap:anywhere]', checked && (badAmount || noName) && 'text-destructive')}>
            {amount ? <span className="font-semibold tabular-nums">{amount} </span> : null}
            {ingredient.name || t('recipes.form.name')}
            {ingredient.note ? <span className="text-muted-foreground">, {ingredient.note}</span> : null}
          </span>
          {status && !question ? <span className="block text-sm text-muted-foreground">{status}</span> : null}
        </span>
        <ChevronDown aria-hidden className={cn('size-5 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none', open && 'rotate-180')} />
      </button>

      {question ? (
        <div className="mx-2 mb-3 flex flex-col gap-2 rounded-xl bg-muted px-3 py-3">
          <p className="flex gap-2 text-[15px] font-medium [overflow-wrap:anywhere]">
            <CircleHelp aria-hidden className="mt-0.5 size-5 shrink-0 text-prio-orange" />
            {question.kind === 'amount'
              ? t('recipes.form.askAmount', { text: question.question.text })
              : t('recipes.form.askName', { name: ingredient.name, known: question.known.name })}
          </p>
          <div className="flex flex-wrap gap-2">
            {question.kind === 'amount' ? (
              question.question.options.map((option, index) => (
                <Button
                  key={index}
                  type="button"
                  variant="outline"
                  onClick={() =>
                    onPatch({ quantity: numberText(option.quantity), unit: option.unit ?? '', note: option.note ?? ingredient.note, question: null })
                  }
                >
                  {[amountText(option), option.note].filter(Boolean).join(' ')}
                </Button>
              ))
            ) : (
              <>
                <Button type="button" variant="outline" className="h-auto min-h-11 whitespace-normal" onClick={() => onPatch({ name: question.known.name, nameChecked: true })}>
                  {t('recipes.form.askNameYes', { known: question.known.name })}
                </Button>
                <Button type="button" variant="outline" onClick={() => onPatch({ nameChecked: true })}>
                  {t('recipes.form.askNameNo')}
                </Button>
              </>
            )}
          </div>
        </div>
      ) : null}

      {open ? (
        <div className="flex flex-col gap-4 px-2 pt-1 pb-4">
          <FormField
            id={`${id}-name`}
            label={t('recipes.form.name')}
            value={ingredient.name}
            maxLength={ITEM_NAME_MAX}
            autoComplete="off"
            onChange={(e) => onPatch({ name: e.target.value, ...(nameKey(e.target.value) === nameKey(ingredient.name) ? {} : { nameChecked: false }) })}
          />
          <div className="grid grid-cols-2 gap-3">
            <FormField
              id={`${id}-quantity`}
              label={t('recipes.form.quantity')}
              inputMode="text"
              value={ingredient.quantity}
              onChange={(e) => onPatch({ quantity: e.target.value, question: null })}
              error={badAmount ? t('recipes.form.quantityBroken') : undefined}
              autoComplete="off"
            />
            <div className="flex flex-col gap-2">
              <Label htmlFor={`${id}-unit`} className="text-[15px]">
                {t('recipes.form.unit')}
              </Label>
              <select id={`${id}-unit`} value={ingredient.unit} onChange={(e) => onPatch({ unit: e.target.value, question: null })} className={selectClass}>
                <option value="">{t('recipes.form.unitNone')}</option>
                {units.map((u) => (
                  <option key={u} value={u}>
                    {u}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <FormField
            id={`${id}-note`}
            label={t('recipes.form.note')}
            placeholder={t('recipes.form.notePlaceholder')}
            value={ingredient.note}
            maxLength={INGREDIENT_NOTE_MAX}
            autoComplete="off"
            onChange={(e) => onPatch({ note: e.target.value })}
          />
          <FormField
            id={`${id}-section`}
            label={t('recipes.form.section')}
            placeholder={t('recipes.form.sectionPlaceholder')}
            value={ingredient.section}
            maxLength={SECTION_MAX}
            autoComplete="off"
            onChange={(e) => onPatch({ section: e.target.value })}
          />
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" variant="outline" size="icon" disabled={!onUp} aria-label={t('recipes.form.up')} title={t('recipes.form.up')} onClick={() => onUp?.()}>
              <ArrowUp />
            </Button>
            <Button type="button" variant="outline" size="icon" disabled={!onDown} aria-label={t('recipes.form.down')} title={t('recipes.form.down')} onClick={() => onDown?.()}>
              <ArrowDown />
            </Button>
            <Button type="button" variant="ghost" className="text-destructive" onClick={onRemove}>
              <Trash2 aria-hidden />
              {t('recipes.form.remove')}
            </Button>
            <Button type="button" variant="outline" className="ml-auto" onClick={onToggle}>
              {t('recipes.form.close')}
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
