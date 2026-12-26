import { useId, useState, type FormEvent } from 'react';
import { ChevronDown, Eye, Info, Trash2, X } from 'lucide-react';
import { selectClass } from '@/shared/catalog/ItemFields';
import { t } from '@/shared/i18n';
import { useUnsaved } from '@/shared/lib/unsaved';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import { FormField } from '@/shared/ui/form-field';
import { Label } from '@/shared/ui/label';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/shared/ui/sheet';
import { budgetFor, isRhythm, monthOf, parseEuro, perMonth, type Kind } from '../data/finance';
import {
  categoryOptions,
  changedValues,
  changeMonths,
  chosenMonth,
  emptyForm,
  formErrors,
  formFrom,
  inputFrom,
  startMonths,
  startOf,
  type FinanceForm,
  type FormErrors,
  isMoneyDay,
} from '../data/form';
import { useHiddenAmounts } from '../data/hooks';
import { canMakePrivate, toInput, type FinanceInput } from '../data/repository';
import { FINANCE_CATEGORY_MAX, FINANCE_NOTES_MAX, FINANCE_TITLE_MAX, RHYTHMS, type FinanceRow } from '../data/tables';
import { money, monthName } from './describe';
import { PotSwitch } from './PotSwitch';

export type SheetTarget = {
  row: FinanceRow | null;
  kind: Kind;
  /** Neues ist schon auf „einmalig“ gestellt */
  once?: boolean;
};

type Props = {
  today: string;
  userId: string;
  /** eigene und gemeinsame Einträge, für die Kategorie-Vorschläge */
  entries: readonly FinanceRow[];
  /** persönlicher Haushalt: keine Wahl, wer es sieht */
  personal: boolean;
  /** `base`: Stand beim Öffnen */
  onSave: (input: FinanceInput, base: FinanceInput | null) => Promise<void>;
  onDelete: (row: FinanceRow) => void;
};

/** Blatt zum Eintragen und Bearbeiten */
export function FinanceSheet({ target, onClose, ...props }: Props & { target: SheetTarget | null; onClose: () => void }) {
  return (
    <Sheet open={target !== null} onOpenChange={(open) => !open && onClose()}>
      <SheetContent
        side="bottom"
        // Nicht gleich ins erste Feld springen: sonst verdeckt auf dem Handy die Tastatur das Blatt
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          (event.currentTarget as HTMLElement | null)?.focus();
        }}
        className="mx-auto max-h-[92dvh] w-full max-w-lg overflow-y-auto sm:rounded-b-none"
      >
        {target ? <Fields key={target.row?.id ?? 'new'} target={target} {...props} /> : null}
      </SheetContent>
    </Sheet>
  );
}

const OWN = '\u0000eigene';
const ONCE = 'once';

function Fields({ target, today, userId, entries, personal, onSave, onDelete }: Props & { target: SheetTarget }) {
  const id = useId();
  const { row } = target;
  const month = monthOf(today);
  // Der Stand beim Öffnen: Ein Abgleich im Hintergrund ändert das Formular nicht
  const [start] = useState(() => startOf(row ? toInput(row) : null, today, month));
  const [form, setForm] = useState<FinanceForm>(() => (start ? formFrom(start, month) : emptyForm(target.kind, month, target.once ? today : null)));
  const [errors, setErrors] = useState<FormErrors>({});
  const [busy, setBusy] = useState(false);
  useUnsaved(form);
  const [amountsHidden] = useHiddenAmounts();
  const [revealed, setRevealed] = useState(!start);
  const masked = amountsHidden && !revealed;
  const [ownCategory, setOwnCategory] = useState(false);
  const [more, setMore] = useState(() => Boolean((!form.once && (form.cancel_by || form.ends_on)) || form.notes));

  const patch = (values: Partial<FinanceForm>) => {
    setForm((prev) => ({ ...prev, ...values }));
    setErrors({});
  };

  const isBudget = form.kind === 'budget';
  // Nur ein Hinweis: Einmaliges und Budget werden nicht verrechnet. Töpfe bleiben getrennt.
  const budget =
    form.kind === 'expense' && form.once && isMoneyDay(form.once_on)
      ? budgetFor(entries.filter((e) => personal || e.visibility === form.visibility), form.category, monthOf(form.once_on))
      : null;
  const options = categoryOptions(form.kind, entries);
  // Die eigene Schreibweise des Eintrags steht immer zur Wahl
  if (form.category && !ownCategory && !options.includes(form.category)) options.unshift(form.category);

  const cents = parseEuro(form.amount);
  const changed = changedValues(start, form) && cents !== null;
  const months = start && changed ? changeMonths(start, form, month) : [];
  const changeMonth = start && changed ? chosenMonth(start, form, month) : undefined;
  const steps = start?.input.steps ?? [];
  const locked = row !== null && row.visibility === 'household' && !canMakePrivate(row, userId);
  const visibilityHint =
    row && form.visibility !== row.visibility
      ? form.visibility === 'private'
        ? 'finance.field.privateMove'
        : 'finance.field.shareMove'
      : form.visibility === 'private'
        ? 'finance.field.privateHint'
        : 'finance.field.sharedHint';

  async function submit(event: FormEvent) {
    event.preventDefault();
    const found = formErrors(start, form, month);
    setErrors(found);
    if (found.cancel_by || found.ends_on || found.notes) setMore(true);
    if (Object.keys(found).length) return;
    setBusy(true);
    try {
      await onSave(inputFrom(start, form, month), start?.input ?? null);
    } finally {
      setBusy(false);
    }
  }

  const amountField = masked ? (
    <div className="flex min-w-0 flex-col gap-2">
      <span className="text-[15px] font-medium">{t(isBudget ? 'finance.field.amountMonth' : 'finance.field.amount')}</span>
      <Button type="button" variant="outline" onClick={() => setRevealed(true)} aria-label={t('finance.amounts.show')}>
        <Eye aria-hidden />
        {t('finance.amounts.masked')}
      </Button>
    </div>
  ) : (
    <FormField
      id={`${id}-amount`}
      label={t(isBudget ? 'finance.field.amountMonth' : 'finance.field.amount')}
      inputMode="decimal"
      value={form.amount}
      autoComplete="off"
      maxLength={16}
      placeholder={t('finance.field.amountPlaceholder')}
      error={errors.amount}
      onChange={(e) => patch({ amount: e.target.value })}
    />
  );

  const onceField = (
    <FormField
      id={`${id}-once`}
      label={t('finance.field.onceOn')}
      type="date"
      value={form.once_on}
      min="1900-01-01"
      max="2199-12-31"
      error={errors.once_on}
      className="min-w-0"
      onChange={(e) => patch({ once_on: e.target.value })}
    />
  );
  const fromField = (
    <div className="flex min-w-0 flex-col gap-2">
      <Label htmlFor={`${id}-from`} className="text-[15px]">
        {t('finance.field.from')}
      </Label>
      <select id={`${id}-from`} value={form.from} onChange={(e) => patch({ from: e.target.value })} className={selectClass}>
        {startMonths(start, month).map((m) => (
          <option key={m} value={m}>
            {monthName(m, today, true)}
          </option>
        ))}
      </select>
    </div>
  );
  const categoryField = (
    <div className="flex min-w-0 flex-col gap-2">
      <Label htmlFor={`${id}-category`} className="text-[15px]">
        {t(isBudget ? 'finance.field.budgetFor' : 'finance.field.category')}
      </Label>
      <select
        id={`${id}-category`}
        value={ownCategory ? OWN : form.category}
        aria-invalid={errors.category && !ownCategory ? true : undefined}
        aria-describedby={errors.category && !ownCategory ? `${id}-category-error` : undefined}
        onChange={(e) => {
          const own = e.target.value === OWN;
          setOwnCategory(own);
          patch({ category: own ? '' : e.target.value });
        }}
        className={selectClass}
      >
        <option value="">{t(isBudget ? 'finance.field.budgetChoose' : 'finance.noCategory')}</option>
        {options.map((name) => (
          <option key={name} value={name}>
            {name}
          </option>
        ))}
        <option value={OWN}>{t(isBudget ? 'finance.field.budgetOwn' : 'finance.field.categoryOwn')}</option>
      </select>
      {ownCategory ? (
        <FormField
          id={`${id}-own`}
          label={t(isBudget ? 'finance.field.budgetName' : 'finance.field.categoryName')}
          value={form.category}
          maxLength={FINANCE_CATEGORY_MAX}
          autoComplete="off"
          autoFocus
          error={errors.category}
          onChange={(e) => patch({ category: e.target.value })}
        />
      ) : null}
      {errors.category && !ownCategory ? <p id={`${id}-category-error`} role="alert" className="text-sm font-medium text-destructive">{errors.category}</p> : null}
    </div>
  );

  return (
    <form noValidate onSubmit={(e) => void submit(e)} className="flex flex-col gap-5 px-4 pb-4">
      <SheetHeader className="px-0 pr-12 pb-0">
        <SheetTitle className="text-[19px] font-semibold">{t(row ? 'finance.edit.title' : 'finance.new.title')}</SheetTitle>
        <SheetDescription className={row ? 'sr-only' : undefined}>{t(isBudget ? 'finance.sheet.hintBudget' : 'finance.sheet.hint')}</SheetDescription>
      </SheetHeader>

      {row ? null : (
        <div role="group" aria-label={t('finance.field.kind')} className="grid grid-cols-3 gap-1 rounded-xl bg-muted p-1">
          {(['expense', 'income', 'budget'] as const).map((kind) => (
            <button
              key={kind}
              type="button"
              aria-pressed={form.kind === kind}
              onClick={() => {
                if (kind === form.kind) return;
                setOwnCategory(false);
                patch({ kind, category: '', cancel_by: '', ...(kind === 'budget' ? { once: false, every: 1, due: '' } : {}) });
              }}
              className={cn(
                'min-h-11 rounded-lg px-2 text-[15px] font-medium transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none',
                form.kind === kind ? 'bg-card font-semibold' : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {t(`finance.kind.${kind}`)}
            </button>
          ))}
        </div>
      )}

      {isBudget ? (
        categoryField
      ) : (
        <FormField
          id={`${id}-title`}
          label={t('finance.field.title')}
          value={form.title}
          maxLength={FINANCE_TITLE_MAX}
          autoComplete="off"
          error={errors.title}
          onChange={(e) => patch({ title: e.target.value })}
        />
      )}

      <div className="flex flex-col gap-2">
        <div className="grid grid-cols-2 items-start gap-3">
          {amountField}
          {isBudget ? (
            fromField
          ) : start && form.once ? (
            onceField
          ) : (
            <div className="flex min-w-0 flex-col gap-2">
              <Label htmlFor={`${id}-rhythm`} className="text-[15px]">
                {t('finance.field.rhythm')}
              </Label>
              <select
                id={`${id}-rhythm`}
                value={form.once ? ONCE : form.every}
                onChange={(e) => {
                  const every = Number(e.target.value);
                  if (e.target.value === ONCE) patch({ once: true, once_on: form.once_on || today });
                  else if (isRhythm(every)) patch({ once: false, every });
                }}
                className={selectClass}
              >
                {RHYTHMS.map((r) => (
                  <option key={r} value={r}>
                    {t(`finance.rhythm.${r}`)}
                  </option>
                ))}
                {/* Regelmäßiges wird nicht nachträglich einmalig: Seine früheren Monate gingen verloren */}
                {start ? null : <option value={ONCE}>{t('finance.rhythm.once')}</option>}
              </select>
            </div>
          )}
        </div>
        {isBudget ? <p className="text-sm text-muted-foreground">{t('finance.budget.hint')}</p> : null}
        {!form.once && form.every > 1 && cents !== null && !masked ? (
          <p className="text-sm text-muted-foreground">
            {t('finance.perMonth', { amount: money(perMonth({ from: month, cents, every: form.every })) })}
          </p>
        ) : null}
      </div>

      {start && changed ? (
        <fieldset className="flex flex-col gap-2 rounded-xl bg-mod-finance/10 p-3">
          <legend className="float-left pb-1 font-semibold">{t('finance.change.title')}</legend>
          <ModeOption
            name={`${id}-mode`}
            checked={form.mode === 'from'}
            onSelect={() => patch({ mode: 'from' })}
            label={t('finance.change.from')}
            hint={t('finance.change.fromHint', {
              amount: masked ? t('finance.amounts.masked') : money(start.edited.cents),
              rhythm: t(`finance.rhythm.${start.edited.every}`),
            })}
          />
          {form.mode === 'from' ? (
            <select
              value={changeMonth}
              onChange={(e) => patch({ changeMonth: e.target.value })}
              aria-label={t('finance.change.month')}
              className={selectClass}
            >
              {months.map((m) => (
                <option key={m} value={m}>
                  {monthName(m, today, true)}
                </option>
              ))}
            </select>
          ) : null}
          <ModeOption
            name={`${id}-mode`}
            checked={form.mode === 'fix'}
            onSelect={() => patch({ mode: 'fix' })}
            label={t('finance.change.fix')}
            hint={t('finance.change.fixHint')}
          />
        </fieldset>
      ) : null}
      {errors.steps ? (
        <p role="alert" className="text-sm font-medium text-destructive">
          {errors.steps}
        </p>
      ) : null}

      {form.once ? (
        <div className="flex flex-col gap-2">
          {start ? (
            categoryField
          ) : (
            <div className="grid grid-cols-2 items-start gap-3">
              {onceField}
              {categoryField}
            </div>
          )}
          <p className="text-sm text-muted-foreground">
            {isMoneyDay(form.once_on) ? t('finance.once.hint', { month: monthName(monthOf(form.once_on), today, true) }) : null}
          </p>
          {/* Immer vorhanden, damit Bildschirmleser den Hinweis ansagen, sobald er erscheint */}
          <div role="status">
            {budget ? (
              <p className="flex items-start gap-2 rounded-xl bg-mod-finance/10 px-3 py-2.5 text-[15px]">
                <Info aria-hidden className="mt-0.5 size-4.5 shrink-0 text-mod-finance" />
                <span className="min-w-0 [overflow-wrap:anywhere]">{t('finance.once.budget', { name: budget.title })}</span>
              </p>
            ) : null}
          </div>
        </div>
      ) : isBudget ? null : (
        <div className="grid grid-cols-2 items-start gap-3">
          <FormField
            id={`${id}-due`}
            label={t(form.kind === 'income' ? 'finance.field.due.income' : 'finance.field.due.expense')}
            type="date"
            value={form.due}
            min="1900-01-01"
            max="2199-12-31"
            error={errors.due}
            className="min-w-0"
            onChange={(e) => patch({ due: e.target.value })}
          />
          {fromField}
        </div>
      )}

      {steps.length > 1 ? (
        <section aria-label={t('finance.history')} className="flex flex-col">
          <h3 className="text-[15px] font-medium">{t('finance.history')}</h3>
          <ul>
            {steps.map((s) => {
              const removed = form.removed.includes(s.from);
              const later = s.from > start!.edited.from;
              const name = monthName(s.from, today, true);
              return removed ? null : (
                <li key={s.from} className="flex min-h-11 items-center justify-between gap-2 text-[15px]">
                  <span className={s === start!.edited ? 'font-medium' : 'text-muted-foreground'}>
                    {t('finance.history.row', {
                      month: name,
                      amount: masked ? t('finance.amounts.masked') : money(s.cents),
                      rhythm: t(`finance.rhythm.${s.every}`),
                    })}
                  </span>
                  {later ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={t('finance.history.remove', { month: name })}
                      title={t('finance.history.remove', { month: name })}
                      onClick={() => patch({ removed: [...form.removed, s.from] })}
                    >
                      <X aria-hidden />
                    </Button>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      {form.once || isBudget ? null : categoryField}

      <div className="flex flex-col gap-4">
        <button
          type="button"
          aria-expanded={more}
          aria-controls={`${id}-more`}
          onClick={() => setMore(!more)}
          className="flex min-h-11 items-center gap-2 self-start rounded-lg font-semibold text-primary focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
        >
          {t(form.once ? 'finance.field.notes' : form.kind === 'expense' ? 'finance.field.more.expense' : 'finance.field.more.income')}
          <ChevronDown aria-hidden className={cn('size-4 transition-transform', more && 'rotate-180')} />
        </button>
        <div id={`${id}-more`} hidden={!more} className={cn(more && 'flex flex-col gap-5')}>
          <div className={form.once ? 'hidden' : 'grid grid-cols-2 items-start gap-3'}>
            {form.kind === 'expense' ? (
              <FormField
                id={`${id}-cancel`}
                label={t('finance.field.cancelBy')}
                type="date"
                value={form.cancel_by}
                min="1900-01-01"
                max="2199-12-31"
                error={errors.cancel_by}
                className="min-w-0"
                onChange={(e) => patch({ cancel_by: e.target.value })}
              />
            ) : null}
            <FormField
              id={`${id}-ends`}
              label={t('finance.field.endsOn')}
              type="date"
              value={form.ends_on}
              min="1900-01-01"
              max="2199-12-31"
              error={errors.ends_on}
              className="min-w-0"
              onChange={(e) => patch({ ends_on: e.target.value })}
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor={`${id}-notes`} className="text-[15px]">
              {t('finance.field.notes')}
            </Label>
            <textarea
              id={`${id}-notes`}
              value={form.notes}
              rows={3}
              maxLength={FINANCE_NOTES_MAX}
              aria-invalid={errors.notes ? true : undefined}
              aria-describedby={errors.notes ? `${id}-notes-error` : undefined}
              onChange={(e) => patch({ notes: e.target.value })}
              className={cn(selectClass, 'h-auto min-h-22 resize-y py-2.5')}
            />
            {errors.notes ? (
              <p id={`${id}-notes-error`} className="text-sm font-medium text-destructive">
                {errors.notes}
              </p>
            ) : null}
          </div>
        </div>
      </div>

      {personal || locked ? null : (
        <div className="flex flex-col gap-2">
          <span aria-hidden className="text-[15px] font-medium">
            {t('finance.field.who')}
          </span>
          <PotSwitch value={form.visibility} onChange={(visibility) => patch({ visibility })} label={t('finance.field.who')} describedBy={`${id}-who`} />
          <p id={`${id}-who`} className="text-sm text-muted-foreground">
            {t(visibilityHint)}
          </p>
        </div>
      )}

      <div className="flex gap-2 pt-1 max-sm:*:flex-1 sm:justify-between">
        {row ? (
          <Button type="button" variant="ghost" className="text-destructive" onClick={() => onDelete(row)}>
            <Trash2 />
            {t('finance.delete')}
          </Button>
        ) : null}
        <Button type="submit" disabled={busy} className="sm:ml-auto">
          {t(row ? 'finance.save' : 'finance.create')}
        </Button>
      </div>
    </form>
  );
}

function ModeOption({ name, checked, onSelect, label, hint }: { name: string; checked: boolean; onSelect: () => void; label: string; hint: string }) {
  return (
    <label className="flex min-h-11 cursor-pointer items-start gap-3">
      <input type="radio" name={name} checked={checked} onChange={onSelect} className="mt-0.5 size-5 shrink-0 accent-primary" />
      <span className="min-w-0">
        <span className="block font-medium">{label}</span>
        <span className="block text-sm text-muted-foreground">{hint}</span>
      </span>
    </label>
  );
}
