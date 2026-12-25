import { nameKey } from '@/shared/catalog/names';
import { t } from '@/shared/i18n';
import { isDayBetween } from '@/shared/lib/days';
import {
  addMonths, changeFrom, correct, currentStep, dueFromShown, dueInRhythm, euroInput, firstSteps, monthOf, nextDue, parseEuro, stepAt, withNewDay,
  type Kind, type StepValues,
} from './finance';
import { containsIban } from './iban';
import type { FinanceInput } from './repository';
import { MAX_STEPS, type Rhythm, type Step } from './tables';

/** Alles im Formular als Text, wie es in den Feldern steht */
export type FinanceForm = {
  kind: Kind;
  /** einmalig am Tag `once_on`; steht beim Bearbeiten fest */
  once: boolean;
  once_on: string;
  /** bei Budgets leer, dort zählt `category` („Wofür?“) */
  title: string;
  amount: string;
  every: Rhythm;
  due: string;
  /** erster Monat, der zählt */
  from: string;
  /** Betrag oder Rhythmus geändert: ab einem Monat, oder war die alte Angabe falsch? */
  mode: 'from' | 'fix';
  changeMonth: string;
  category: string;
  ends_on: string;
  cancel_by: string;
  notes: string;
  visibility: FinanceInput['visibility'];
  /** geplante spätere Änderungen, die entfernt werden sollen (Monate) */
  removed: string[];
};

export type FormErrors = Partial<Record<'title' | 'amount' | 'once_on' | 'due' | 'category' | 'cancel_by' | 'ends_on' | 'notes' | 'steps', string>>;

/** Der gespeicherte Eintrag beim Öffnen; null = neu */
export type FormStart = { input: FinanceInput; edited: Step; due: string } | null;

export function startOf(input: FinanceInput | null, today: string, month: string): FormStart {
  if (!input) return null;
  return { input, edited: currentStep(input.steps, month), due: input.once_on ? '' : (nextDue(input, today)?.day ?? '') };
}

export function emptyForm(kind: Kind, month: string, once: string | null = null): FinanceForm {
  return {
    kind,
    once: once !== null,
    once_on: once ?? '',
    title: '',
    amount: '',
    every: 1,
    due: '',
    from: month,
    mode: 'from',
    changeMonth: addMonths(month, 1),
    category: '',
    ends_on: '',
    cancel_by: '',
    notes: '',
    // Entscheidung A: Neues ist immer erst einmal privat
    visibility: 'private',
    removed: [],
  };
}

export function formFrom(start: NonNullable<FormStart>, month: string): FinanceForm {
  const { input, edited } = start;
  return {
    kind: input.kind,
    once: input.once_on !== null,
    once_on: input.once_on ?? '',
    title: input.title,
    amount: euroInput(edited.cents),
    every: edited.every,
    due: start.due,
    from: input.steps[0]!.from,
    mode: 'from',
    changeMonth: addMonths(edited.from >= month ? edited.from : month, 1),
    category: input.category ?? '',
    ends_on: input.ends_on ?? '',
    cancel_by: input.cancel_by ?? '',
    notes: input.notes ?? '',
    visibility: input.visibility,
    removed: [],
  };
}

const range = (from: string, to: string): string[] => {
  const months: string[] = [];
  for (let m = from; m <= to; m = addMonths(m, 1)) months.push(m);
  return months;
};

/** Auswahl „Gilt ab“: der erste Monat, vor der nächsten Stufe */
export function startMonths(start: FormStart, month: string): string[] {
  const own = start?.input.steps[0]!.from ?? month;
  const second = start?.input.steps[1]?.from;
  const earliest = own < addMonths(month, -36) ? own : addMonths(month, -36);
  const latest = second ? addMonths(second, -1) : own > addMonths(month, 24) ? own : addMonths(month, 24);
  return range(earliest, latest);
}

/** Auswahl „Ab einem Monat“: nach Beginn der bearbeiteten Stufe, sonst wäre es eine Berichtigung */
export function changeMonths(start: NonNullable<FormStart>, form: FinanceForm, month: string): string[] {
  const begin = start.edited.from === start.input.steps[0]!.from ? form.from : start.edited.from;
  const first = addMonths(begin, 1);
  const earliest = first < addMonths(month, -36) ? addMonths(month, -36) : first;
  const last = addMonths(begin > month ? begin : month, 24);
  return range(earliest, last);
}

/** Der gewählte Monat, sonst der erste mögliche (z. B. wenn „Gilt ab“ verschoben wurde) */
export function chosenMonth(start: NonNullable<FormStart>, form: FinanceForm, month: string): string {
  const months = changeMonths(start, form, month);
  return months.includes(form.changeMonth) ? form.changeMonth : months[0]!;
}

export const changedValues = (start: FormStart, form: FinanceForm): boolean =>
  start !== null && !form.once && (parseEuro(form.amount) !== start.edited.cents || form.every !== start.edited.every);

/** Fertige Stufen aus dem Formular; nur aufrufen, wenn der Betrag stimmt */
export function stepsFrom(start: FormStart, form: FinanceForm, month: string): Step[] {
  const cents = parseEuro(form.amount) ?? 0;
  if (form.once) {
    // Es zählt nur der Betrag; Unberührtes bleibt, wie es gespeichert ist
    if (start?.input.once_on && start.input.once_on === form.once_on && start.input.steps[0]!.cents === cents) return start.input.steps;
    return firstSteps(monthOf(form.once_on), { cents, every: 1, due: null });
  }
  if (!start) return firstSteps(form.from, { cents, every: form.every, due: form.due || null });

  const newDay = form.due !== start.due;
  const newRhythm = form.every !== start.edited.every;

  const index = start.input.steps.findIndex((s) => s.from === start.edited.from);
  const kept = start.input.steps.flatMap((s, i) =>
    i > index && form.removed.includes(s.from) ? [] : [i === 0 && s.from !== form.from ? { ...s, from: form.from } : s],
  );
  const edited = kept[index]!;
  // Der angezeigte Termin kann schon aus einer späteren Stufe stammen; ein neuer Tag gehört dann zu ihr
  const source = (start.due && stepAt(kept, monthOf(start.due))) || edited;
  const dayed = newDay ? withNewDay(kept, edited.from, source, form.due || null) : kept;
  if (!changedValues(start, form)) return dayed;

  const here = source.from === edited.from;
  const from = form.mode === 'fix' ? edited.from : chosenMonth(start, form, month);
  // Unberührt bleibt der gespeicherte Tag: Der 31. soll nicht zum 28. werden, nur weil gerade Februar ist
  let due = edited.due ?? null;
  if (newDay && here) due = form.due || null;
  else if (newRhythm && due) {
    if (form.mode === 'from') due = dueInRhythm(edited, from, form.every);
    else due = here && start.due ? dueFromShown(start.due, form.every, due) : dueInRhythm(edited, month, form.every);
  }
  const values: StepValues = { cents, every: form.every, due };
  if (form.mode === 'fix') return correct(dayed, edited, values);
  // Bis zum gewählten Monat bleibt alles, wie es war; nur die spätere Stufe, deren Termin angezeigt war, bekommt den neuen Tag
  const before = kept.map((s, i) => (s.from >= from || (!here && s === source) ? dayed[i]! : s));
  return changeFrom(before, edited, from, values);
}

export const isMoneyDay = (day: string) => isDayBetween(day, '1900-01-01', '2199-12-31');

export function formErrors(start: FormStart, form: FinanceForm, month: string): FormErrors {
  const errors: FormErrors = {};
  if (form.kind === 'budget') {
    if (!form.category.trim()) errors.category = t('validation.required');
  } else if (!form.title.trim()) errors.title = t('validation.required');
  else if (containsIban(form.title)) errors.title = t('finance.field.iban');
  if (parseEuro(form.amount) === null) errors.amount = t('finance.field.amountInvalid');
  if (containsIban(form.category)) errors.category = t('finance.field.iban');
  if (containsIban(form.notes)) errors.notes = t('finance.field.iban');
  if (form.once) {
    if (!isMoneyDay(form.once_on)) errors.once_on = t('finance.field.dateInvalid');
    return errors;
  }
  if (form.kind !== 'budget' && form.due && !isMoneyDay(form.due)) errors.due = t('finance.field.dateInvalid');
  if (form.kind === 'expense' && form.cancel_by && !isMoneyDay(form.cancel_by)) errors.cancel_by = t('finance.field.dateInvalid');
  if (form.ends_on && !isMoneyDay(form.ends_on)) errors.ends_on = t('finance.field.dateInvalid');
  else if (form.ends_on && form.ends_on < form.from) errors.ends_on = t('finance.field.endsTooEarly');
  if (start && !errors.amount && !errors.ends_on && changedValues(start, form) && form.mode === 'from' && form.ends_on && chosenMonth(start, form, month) > form.ends_on) {
    errors.steps = t('finance.change.afterEnd');
  } else if (!errors.amount && stepsFrom(start, form, month).length > MAX_STEPS) errors.steps = t('finance.error.steps');
  return errors;
}

export function inputFrom(start: FormStart, form: FinanceForm, month: string): FinanceInput {
  // Ein Budget hat nur „Wofür?“: Es ist Bezeichnung und Kategorie zugleich
  const renamed = !start || start.input.category !== form.category;
  return {
    kind: form.kind,
    title: form.kind === 'budget' && renamed ? form.category : form.title,
    category: form.category || null,
    steps: stepsFrom(start, form, month),
    once_on: form.once ? form.once_on : null,
    ends_on: form.once ? null : form.ends_on || null,
    cancel_by: form.kind === 'expense' && !form.once ? form.cancel_by || null : null,
    notes: form.notes || null,
    visibility: form.visibility,
  };
}

/**
 * Vorschläge und schon benutzte Kategorien derselben Art, ohne Doppelte (Groß-/Kleinschreibung zählt nicht). Bei Ausgaben
 * stehen auch die Budgets zur Wahl.
 */
export function categoryOptions(kind: Kind, used: readonly { kind: string; category: string | null }[]): string[] {
  const byKey = new Map<string, string>();
  for (const name of [...used.filter((e) => e.kind === kind || (kind === 'expense' && e.kind === 'budget')).map((e) => e.category), ...t(`finance.categories.${kind}`).split('|')]) {
    if (name && !byKey.has(nameKey(name))) byKey.set(nameKey(name), name);
  }
  return [...byKey.values()].sort((a, b) => a.localeCompare(b, 'de'));
}

