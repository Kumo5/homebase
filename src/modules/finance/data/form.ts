import { nameKey } from '@/shared/catalog/names';
import { t } from '@/shared/i18n';
import { isDayBetween } from '@/shared/lib/days';
import {
  addMonths, changeFrom, currentStep, dueAt, euroInput, firstSteps, maxDay, monthOf, parseEuro, slotMonth, slotOf, withDay, withNewDay,
  type Kind,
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
  /** „Abgebucht im“ bei Selteneres als monatlich: Monat im Takt (`slotOf`), leer = noch nicht gewählt */
  slot: string;
  /** Tag im Monat, nur für den Kalender; leer = monatlich kein fester Tag, sonst der 1. */
  day: string;
  /** Betrag oder Rhythmus geändert: leer = sofort, sonst ab diesem späteren Monat */
  changeMonth: string;
  category: string;
  ends_on: string;
  cancel_by: string;
  notes: string;
  visibility: FinanceInput['visibility'];
  /** geplante spätere Änderungen, die entfernt werden sollen (Monate) */
  removed: string[];
};

export type FormErrors = Partial<Record<'title' | 'amount' | 'once_on' | 'slot' | 'category' | 'cancel_by' | 'ends_on' | 'notes' | 'steps', string>>;

/** Der gespeicherte Eintrag beim Öffnen; null = neu */
export type FormStart = { input: FinanceInput; edited: Step; slot: string; day: string } | null;

export function startOf(input: FinanceInput | null, month: string): FormStart {
  if (!input) return null;
  const edited = currentStep(input.steps, month);
  const { due, every } = edited;
  return { input, edited, slot: due && every > 1 ? String(slotOf(due, every)) : '', day: due ? String(Number(due.slice(8))) : '' };
}

export function emptyForm(kind: Kind, once: string | null = null): FinanceForm {
  return {
    kind,
    once: once !== null,
    once_on: once ?? '',
    title: '',
    amount: '',
    every: 1,
    slot: '',
    day: '',
    changeMonth: '',
    category: '',
    ends_on: '',
    cancel_by: '',
    notes: '',
    // Entscheidung A: Neues ist immer erst einmal privat
    visibility: 'private',
    removed: [],
  };
}

export function formFrom(start: NonNullable<FormStart>): FinanceForm {
  const { input, edited } = start;
  return {
    kind: input.kind,
    once: input.once_on !== null,
    once_on: input.once_on ?? '',
    title: input.title,
    amount: euroInput(edited.cents),
    every: edited.every,
    slot: start.slot,
    day: start.day,
    changeMonth: '',
    category: input.category ?? '',
    ends_on: input.ends_on ?? '',
    cancel_by: input.cancel_by ?? '',
    notes: input.notes ?? '',
    visibility: input.visibility,
    removed: [],
  };
}

/** Neuer Rhythmus: Der gewählte Monat bleibt, soweit er noch eindeutig ist; zurück zum alten Rhythmus gilt wieder das Gespeicherte */
export function withRhythm(start: FormStart, form: FinanceForm, every: Rhythm): Pick<FinanceForm, 'every' | 'slot'> {
  if (start?.edited.every === every) return { every, slot: start.slot };
  return { every, slot: every > 1 && form.every > every && form.slot ? String(Number(form.slot) % every) : '' };
}

/** Schon vor diesem Monat zu Ende: zählt nicht mehr, Änderungen berichtigen dann nur noch */
export const isEnded = (form: FinanceForm, month: string): boolean => !form.once && Boolean(form.ends_on) && form.ends_on < month;

/** Betrag oder Rhythmus geändert: Dann fragt das Formular „Gilt ab“ */
export const changedValues = (start: FormStart, form: FinanceForm): boolean =>
  start !== null && !form.once && (parseEuro(form.amount) !== start.edited.cents || form.every !== start.edited.every);

/** Auswahl „Gilt ab“ neben „Sofort“ */
export function changeMonths(start: NonNullable<FormStart>, month: string): string[] {
  const begin = start.edited.from > month ? start.edited.from : month;
  return Array.from({ length: 24 }, (_, i) => addMonths(begin, i + 1));
}

export const dayOf = (form: FinanceForm): number => Math.min(Number(form.day || 1), maxDay(form.every, form.slot ? Number(form.slot) : null));

/** Der Termin aus „Abgebucht im“ und „Tag“: der nächste passende Monat, `from` zählt mit */
function dueOf(form: FinanceForm, from: string): string | null {
  if (form.every === 1) return form.day ? dueAt(from, 1, dayOf(form)) : null;
  return form.slot ? dueAt(slotMonth(from, form.every, Number(form.slot)), form.every, dayOf(form)) : null;
}

/** Beginnt es bewusst später als im nächsten passenden Monat? Dann sagt das Formular es dazu. */
export function firstLater(start: FormStart, form: FinanceForm, month: string): string | null {
  const due = start?.edited.due;
  if (!start || !due || form.every === 1 || form.every !== start.edited.every || form.slot !== start.slot) return null;
  const slot = Number(form.slot);
  const first = slotMonth(monthOf(due) > start.edited.from ? monthOf(due) : start.edited.from, form.every, slot);
  return first > slotMonth(month, form.every, slot) ? first : null;
}

/** Fertige Stufen aus dem Formular; nur aufrufen, wenn der Betrag stimmt. Unberührtes bleibt, wie es gespeichert ist. */
export function stepsFrom(start: FormStart, form: FinanceForm, month: string): Step[] {
  const cents = parseEuro(form.amount) ?? 0;
  const { every } = form;
  if (form.once) {
    if (start?.input.once_on && start.input.once_on === form.once_on && start.input.steps[0]!.cents === cents) return start.input.steps;
    return firstSteps(monthOf(form.once_on), { cents, every: 1, due: null });
  }
  if (!start) return firstSteps(month, { cents, every, due: dueOf(form, month) });

  const { edited, input } = start;
  const kept = input.steps.filter((s) => !form.removed.includes(s.from));
  const values = changedValues(start, form);
  const newRhythm = every !== edited.every;
  const newMonth = newRhythm || form.slot !== start.slot;
  const newDue = newMonth || form.day !== start.day;
  if (!values && !newDue) return kept;

  const ended = isEnded(form, month);
  const later = values && !ended && form.changeMonth ? form.changeMonth : null;
  // „Sofort“: ab diesem Monat, frühere behalten ihren Betrag. Hat die Stufe erst jetzt oder noch gar nicht begonnen, wird sie ersetzt
  const from = later ?? (ended || edited.from > month ? edited.from : month);
  const begin = later ?? (ended ? edited.from : month);
  let due = edited.due ?? null;
  if (newMonth || (newDue && (!due || !form.day))) due = dueOf(form, begin);
  else if (newDue && due) due = withDay(due, every, dayOf(form), slotMonth(begin, every, slotOf(due, every)));

  // Schon geplante Änderungen ziehen beim Tag mit, aber nur im selben Takt
  const dayed = newDue && !newRhythm ? withNewDay(kept, edited.from, edited, due) : kept;
  const steps = values ? changeFrom(kept.map((s, i) => (s.from >= from ? dayed[i]! : s)), edited, from, { cents, every, due }) : dayed;

  // Selbst ein Monat vor dem Beginn gewählt: Der Beginn rückt mit, sonst fehlte die Zahlung in Rechnung und Kalender
  const first = steps[0]!;
  if (newMonth && form.slot && !later && !ended && first.from > month) {
    const wanted = slotMonth(month, every, Number(form.slot));
    if (wanted < first.from) return [{ ...first, from: wanted }, ...steps.slice(1)];
  }
  return steps;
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
  // Fehlte der Monat schon beim Öffnen, bleibt er freiwillig: Sonst ließe sich nicht einmal die Notiz ändern. Ein Tag allein ginge aber verloren.
  if (form.kind !== 'budget' && form.every > 1 && !form.slot && !(start && !start.slot && start.edited.every === form.every && form.day === start.day)) errors.slot = t('finance.field.slotMissing');
  if (form.kind === 'expense' && form.cancel_by && !isMoneyDay(form.cancel_by)) errors.cancel_by = t('finance.field.dateInvalid');
  if (form.ends_on && !isMoneyDay(form.ends_on)) errors.ends_on = t('finance.field.dateInvalid');
  if (start && !errors.amount && !errors.ends_on && changedValues(start, form) && !isEnded(form, month) && form.ends_on && form.changeMonth > form.ends_on) {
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

