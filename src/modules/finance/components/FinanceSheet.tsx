import { useId, useState, type FormEvent } from 'react';
import { ChevronDown, Eye, Info, Trash2 } from 'lucide-react';
import { selectClass } from '@/shared/catalog/ItemFields';
import { t } from '@/shared/i18n';
import { useUnsaved } from '@/shared/lib/unsaved';
import { cn } from '@/shared/lib/utils';
import { useLayout } from '@/shared/modules/LayoutProvider';
import { Button } from '@/shared/ui/button';
import { FormField } from '@/shared/ui/form-field';
import { Label } from '@/shared/ui/label';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/shared/ui/sheet';
import { budgetFor, isRhythm, maxDay, monthOf, parseEuro, type Kind } from '../data/finance';
import {
  categoryOptions,
  changedValues,
  changeMonths,
  dayOf,
  emptyForm,
  firstLater,
  formErrors,
  formFrom,
  inputFrom,
  isEnded,
  startOf,
  withRhythm,
  type FinanceForm,
  type FormErrors,
  isMoneyDay,
} from '../data/form';
import { useHiddenAmounts } from '../data/hooks';
import { canMakePrivate, toInput, type FinanceInput } from '../data/repository';
import { FINANCE_CATEGORY_MAX, FINANCE_NOTES_MAX, FINANCE_TITLE_MAX, RHYTHMS, type FinanceRow, type Step } from '../data/tables';
import { money, monthName, slotName } from './describe';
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
  const [start] = useState(() => startOf(row ? toInput(row) : null, month));
  const [form, setForm] = useState<FinanceForm>(() => (start ? formFrom(start) : emptyForm(target.kind, target.once ? today : null)));
  const [errors, setErrors] = useState<FormErrors>({});
  const [busy, setBusy] = useState(false);
  useUnsaved(form);
  const [amountsHidden] = useHiddenAmounts();
  const [revealed, setRevealed] = useState(!start);
  const masked = amountsHidden && !revealed;
  const [ownCategory, setOwnCategory] = useState(false);
  const [more, setMore] = useState(() => Boolean((!form.once && (form.cancel_by || form.ends_on || (form.every === 1 && form.day))) || form.notes));

  const patch = (values: Partial<FinanceForm>) => {
    setForm((prev) => ({ ...prev, ...values }));
    setErrors({});
  };

  const isBudget = form.kind === 'budget';
  const { layout } = useLayout();
  // Nur ein Hinweis: Einmaliges und Budget werden nicht verrechnet. Töpfe bleiben getrennt.
  const budget =
    layout.financeBudgets && form.kind === 'expense' && form.once && isMoneyDay(form.once_on)
      ? budgetFor(entries.filter((e) => personal || e.visibility === form.visibility), form.category, monthOf(form.once_on))
      : null;
  const options = categoryOptions(form.kind, entries);
  // Die eigene Schreibweise des Eintrags steht immer zur Wahl
  if (form.category && !ownCategory && !options.includes(form.category)) options.unshift(form.category);

  const ended = isEnded(form, month);
  const asksWhen = start !== null && changedValues(start, form) && parseEuro(form.amount) !== null && !ended;
  const steps = start?.input.steps ?? [];
  const planned = steps.filter((s) => s.from > start!.edited.from && !form.removed.includes(s.from));
  const past = steps.filter((s) => s.from <= start!.edited.from);
  const rare = !isBudget && !form.once && form.every > 1;
  const side = form.kind === 'income' ? 'income' : 'expense';
  const first = rare ? firstLater(start, form, month) : null;
  const stepText = (key: 'finance.planned' | 'finance.history.row', s: Step) =>
    t(key, { month: monthName(s.from, today, true), amount: masked ? t('finance.amounts.masked') : money(s.cents), rhythm: t(`finance.rhythm.${s.every}`) });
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
  const dayField = (label: string, hint?: string) => (
    <div className="flex min-w-0 flex-col gap-2">
      <Label htmlFor={`${id}-day`} className="text-[15px]">
        {label}
      </Label>
      <select
        id={`${id}-day`}
        value={rare ? dayOf(form) : form.day}
        aria-describedby={hint ? `${id}-day-hint` : undefined}
        onChange={(e) => patch({ day: e.target.value })}
        className={selectClass}
      >
        {rare ? null : <option value="">{t('finance.field.dayNone')}</option>}
        {Array.from({ length: maxDay(form.every, form.slot ? Number(form.slot) : null) }, (_, i) => (
          <option key={i} value={i + 1}>
            {i + 1}.
          </option>
        ))}
      </select>
      {hint ? (
        <p id={`${id}-day-hint`} className="text-sm text-muted-foreground">
          {hint}
        </p>
      ) : null}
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
                patch({ kind, category: '', cancel_by: '', ...(kind === 'budget' ? { once: false, every: 1, slot: '', day: '' } : {}) });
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
        <div className={cn('grid items-start gap-3', !isBudget && 'grid-cols-2')}>
          {amountField}
          {isBudget ? null : start && form.once ? (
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
                  else if (isRhythm(every)) patch({ once: false, ...withRhythm(start, form, every) });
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
        {planned.map((s) => (
          <p key={s.from} className="flex min-h-11 items-center justify-between gap-2 text-sm text-muted-foreground">
            <span className="min-w-0">{stepText('finance.planned', s)}</span>
            <Button
              type="button"
              variant="ghost"
              className="shrink-0 text-primary"
              aria-label={t('finance.history.remove', { month: monthName(s.from, today, true) })}
              onClick={() => patch({ removed: [...form.removed, s.from] })}
            >
              {t('finance.planned.remove')}
            </Button>
          </p>
        ))}
      </div>

      {asksWhen ? (
        <div className="flex flex-col gap-2">
          <Label htmlFor={`${id}-change`} className="text-[15px]">
            {t('finance.field.from')}
          </Label>
          <select id={`${id}-change`} value={form.changeMonth} onChange={(e) => patch({ changeMonth: e.target.value })} className={selectClass}>
            <option value="">{t('finance.change.now')}</option>
            {changeMonths(start, month).map((m) => (
              <option key={m} value={m}>
                {monthName(m, today, true)}
              </option>
            ))}
          </select>
          {form.changeMonth ? (
            <p className="text-sm text-muted-foreground">
              {t('finance.change.until', { amount: masked ? t('finance.amounts.masked') : money(start.edited.cents), rhythm: t(`finance.rhythm.${start.edited.every}`) })}
            </p>
          ) : null}
        </div>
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
      ) : rare ? (
        <div className="flex flex-col gap-2">
          <div className="grid grid-cols-[1fr_96px] items-start gap-3">
            <div className="flex min-w-0 flex-col gap-2">
              <Label htmlFor={`${id}-slot`} className="text-[15px]">
                {t(`finance.field.slot.${side}`)}
              </Label>
              <select
                id={`${id}-slot`}
                value={form.slot}
                aria-invalid={errors.slot ? true : undefined}
                aria-describedby={`${id}-slot-hint`}
                onChange={(e) => patch({ slot: e.target.value })}
                className={cn(selectClass, 'aria-invalid:border-destructive')}
              >
                {/* Einmal gewählt, bleibt es ein Monat: Leer zählte der Eintrag nirgends mit */}
                {form.slot ? null : <option value="">{t('finance.field.slotChoose')}</option>}
                {Array.from({ length: form.every }, (_, i) => (
                  <option key={i} value={i}>
                    {slotName(i, form.every)}
                  </option>
                ))}
              </select>
            </div>
            {dayField(t('finance.field.day'))}
          </div>
          <p id={`${id}-slot-hint`} role={errors.slot ? 'alert' : undefined} className={cn('text-sm', errors.slot ? 'font-medium text-destructive' : 'text-muted-foreground')}>
            {errors.slot ??
              (form.slot
                ? `${form.every === 12 ? t('finance.field.slotHint.one', { month: slotName(Number(form.slot), 12) }) : t('finance.field.slotHint.many')}${first ? ` ${t('finance.field.slotFirst', { month: monthName(first, today, true) })}` : ''}`
                : t('finance.field.slotUnknown'))}
          </p>
        </div>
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
          {t(form.once ? 'finance.field.notes' : 'finance.field.more')}
          <ChevronDown aria-hidden className={cn('size-4 transition-transform', more && 'rotate-180')} />
        </button>
        <div id={`${id}-more`} hidden={!more} className={cn(more && 'flex flex-col gap-5')}>
          {isBudget || rare || form.once ? null : dayField(t(`finance.field.day.${side}`), t(side === 'income' ? 'finance.field.dayHint.income' : 'finance.field.dayHint'))}
          <div className={form.once ? 'hidden' : 'flex flex-col gap-5'}>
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
              hint={ended ? t('finance.field.ended') : undefined}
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
          {past.length > 1 ? (
            <section aria-label={t('finance.history')}>
              <h3 className="text-[15px] font-medium">{t('finance.history')}</h3>
              <ul className="pt-1 text-sm leading-7 text-muted-foreground">
                {past.map((s) => (
                  <li key={s.from}>{stepText('finance.history.row', s)}</li>
                ))}
              </ul>
            </section>
          ) : null}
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
