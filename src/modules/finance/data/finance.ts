import { nameKey } from '@/shared/catalog/names';
import { addDays, daysBetween } from '@/shared/lib/days';
import { RHYTHMS, type FinanceRow, type Rhythm, type Step } from './tables';

/**
 * Rechnen mit Einnahmen und Fixkosten. Monate stehen als ihr erster Tag („2026-12-01“), Beträge in ganzen Cent.
 */
export type Pot = FinanceRow['visibility'];
export type Kind = FinanceRow['kind'];
type Entry = Pick<FinanceRow, 'kind' | 'steps' | 'ends_on'> & Partial<Pick<FinanceRow, 'once_on'>>;

export const HINT_DAYS = 30;

export const monthOf = (day: string): string => `${day.slice(0, 7)}-01`;

const monthIndex = (day: string): number => Number(day.slice(0, 4)) * 12 + Number(day.slice(5, 7)) - 1;
const fromIndex = (index: number): string =>
  `${String(Math.floor(index / 12)).padStart(4, '0')}-${String((index % 12) + 1).padStart(2, '0')}-01`;

export const addMonths = (month: string, amount: number): string => fromIndex(monthIndex(month) + amount);

/** Was in diesem Monat gilt; davor gab es den Eintrag noch nicht */
export function stepAt(steps: readonly Step[], month: string): Step | null {
  return steps.findLast((s) => s.from <= month) ?? null;
}

/** Die Stufe, die man beim Bearbeiten vor sich hat: die jetzige, bei Künftigem die erste */
export const currentStep = (steps: readonly Step[], month: string): Step => stepAt(steps, month) ?? steps[0]!;

/** Zählt der regelmäßige Eintrag in diesem Monat? Der letzte Monat zählt noch ganz mit. Einmaliges rechnet onceSum. */
export function activeStep(entry: Entry, month: string): Step | null {
  if (entry.once_on) return null;
  return entry.ends_on && entry.ends_on < month ? null : stepAt(entry.steps, month);
}

export const isOver = (entry: Pick<Entry, 'ends_on'>, today: string): boolean => entry.ends_on !== null && entry.ends_on < today;

/** Zwölftel-Cent, damit beim Umrechnen aufs Jahr nichts verloren geht; gerundet wird erst die Summe */
const twelfths = (step: Step | null): number => (step ? step.cents * (12 / step.every) : 0);
export const perMonth = (step: Step): number => Math.round(twelfths(step) / 12);

export function monthlySum(entries: readonly Entry[], month: string): number {
  return Math.round(entries.reduce((sum, e) => sum + twelfths(activeStep(e, month)), 0) / 12);
}

export const onceIn = (entry: Pick<Entry, 'once_on'>, month: string): boolean => Boolean(entry.once_on) && monthOf(entry.once_on!) === month;

/** Mit Vorzeichen: Einnahmen plus, Ausgaben minus */
export const onceCents = (entry: Entry): number => (entry.kind === 'income' ? 1 : -1) * entry.steps[0]!.cents || 0;

export type Summary = {
  income: number;
  fixed: number;
  /** fest eingeplant, wird immer voll abgezogen */
  budgets: number;
  /** Einmaliges dieses Monats, Einnahmen minus Ausgaben */
  once: number;
  free: number;
};

export function summary(entries: readonly Entry[], month: string): Summary {
  const of = (kind: Kind) => monthlySum(entries.filter((e) => e.kind === kind), month);
  const [income, fixed, budgets] = [of('income'), of('expense'), of('budget')];
  const once = entries.filter((e) => onceIn(e, month)).reduce((sum, e) => sum + onceCents(e), 0);
  return { income, fixed, budgets, once, free: income - fixed - budgets + once };
}

/**
 * Was Kachel und Widget zeigen: der eigene Topf; ohne eigene Einträge steht der gemeinsame vorn. Vermischt werden sie nie.
 * `isPrivate` = nur für einen selbst zu sehen (Schloss).
 */
export function frontPot<E extends Entry & { visibility: string }>({ personal, entries }: { personal: boolean; entries: readonly E[] }, month: string) {
  const own = personal ? [...entries] : entries.filter((e) => e.visibility === 'private');
  const shared = personal ? [] : entries.filter((e) => e.visibility === 'household');
  const main = own.length ? own : shared;
  return { own, shared, main, isPrivate: main === own && !personal, isShared: main === shared && main.length > 0, free: summary(main, month).free };
}

const lastDay = (month: string): number => Number(addDays(addMonths(month, 1), -1).slice(8));

/** Der Tag aus `anchor` in diesem Monat, höchstens der Monatsletzte (31. → 28. Februar) */
const dayIn = (month: string, anchor: string): string =>
  month.slice(0, 8) + String(Math.min(Number(anchor.slice(8)), lastDay(month))).padStart(2, '0');

/** Nächste Buchung ab `today`, mit dem Betrag, der dann gilt */
export function nextDue(entry: Entry, today: string): { day: string; cents: number } | null {
  if (entry.once_on) return entry.once_on < today ? null : { day: entry.once_on, cents: entry.steps[0]!.cents };
  const first = monthIndex(today);
  const latest = Math.max(first, ...entry.steps.map((s) => monthIndex(s.due && s.due > s.from ? s.due : s.from)));
  for (let index = first; index <= latest + 12; index++) {
    const month = fromIndex(index);
    const step = activeStep(entry, month);
    if (!step?.due || (index - monthIndex(step.due)) % step.every !== 0) continue;
    const day = dayIn(month, step.due);
    // „Nächste Abbuchung“ im Februar heißt: vorher keine
    if (day < today || day < step.due) continue;
    return entry.ends_on && day > entry.ends_on ? null : { day, cents: step.cents };
  }
  return null;
}

export type Debit = { day: string; cents: number };

/** Buchungen von `from` bis `to`. Vor dem ersten eingetragenen Termin steht keine: Ob es sie gab, weiß die App nicht. */
export function debitsIn(entry: Entry, from: string, to: string): Debit[] {
  if (entry.once_on) return entry.once_on >= from && entry.once_on <= to ? [{ day: entry.once_on, cents: entry.steps[0]!.cents }] : [];
  const days: Debit[] = [];
  const start = entry.steps[0]!.from > from ? entry.steps[0]!.from : from;
  for (let index = monthIndex(start); index <= monthIndex(to); index++) {
    const month = fromIndex(index);
    const step = activeStep(entry, month);
    if (!step?.due || (index - monthIndex(step.due)) % step.every !== 0) continue;
    const day = dayIn(month, step.due);
    if (day < from || day > to || day < step.due || (entry.ends_on && day > entry.ends_on)) continue;
    days.push({ day, cents: step.cents });
  }
  return days;
}

export type YearMonth<T> = {
  month: string;
  fixed: number;
  once: number;
  /** was diesen Monat besonders macht: Einmaliges und alles, was nicht jeden Monat kommt */
  special: { entry: T; cents: number }[];
};

/**
 * Was in zwölf Monaten ab `first` wirklich abgeht (ohne Budgets). Anders als im Kalender zählt der Takt zurück bis „gilt ab“:
 * Steht „nächste Abbuchung 1. Januar“, gehört die Miete auch in den Dezember. `undated`: Bei ihnen fehlt der Monat.
 */
export function yearOf<T extends Entry>(entries: readonly T[], first: string): { months: YearMonth<T>[]; undated: T[] } {
  const undated = new Set<T>();
  const expenses = entries.filter((e) => e.kind === 'expense');
  const months = Array.from({ length: 12 }, (_, i) => {
    const month = addMonths(first, i);
    const result: YearMonth<T> = { month, fixed: 0, once: 0, special: [] };
    for (const entry of expenses) {
      if (onceIn(entry, month)) {
        result.once += entry.steps[0]!.cents;
        result.special.push({ entry, cents: entry.steps[0]!.cents });
      }
      const step = activeStep(entry, month);
      if (!step) continue;
      if (!step.due && step.every > 1) {
        if (step.cents) undated.add(entry);
        continue;
      }
      if (step.due) {
        if ((monthIndex(month) - monthIndex(step.due)) % step.every !== 0) continue;
        if (entry.ends_on && dayIn(month, step.due) > entry.ends_on) continue;
      }
      result.fixed += step.cents;
      if (step.every > 1 && step.cents) result.special.push({ entry, cents: step.cents });
    }
    result.special.sort((a, b) => b.cents - a.cents);
    return result;
  });
  return { months, undated: [...undated] };
}

/** Runde Linien für die Achse: höchstens vier, die oberste liegt auf oder über dem größten Wert */
export function axisOf(max: number): { top: number; lines: number[] } {
  if (max <= 0) return { top: 1, lines: [] };
  let unit = 1000;
  while (max / unit > 4) unit = String(unit).startsWith('2') ? (unit / 2) * 5 : unit * 2;
  const count = Math.ceil(max / unit);
  return { top: count * unit, lines: Array.from({ length: count }, (_, i) => (i + 1) * unit) };
}

/** Budget im selben Topf für diese Kategorie, das in dem Monat gilt (nur für einen Hinweis im Formular) */
export function budgetFor<T extends Pick<FinanceRow, 'kind' | 'steps' | 'ends_on' | 'category' | 'title'>>(entries: readonly T[], category: string, month: string): T | null {
  const key = nameKey(category);
  if (!key) return null;
  return entries.find((e) => e.kind === 'budget' && [e.category, e.title].some((name) => name && nameKey(name) === key) && activeStep(e, month)) ?? null;
}

/** Nächste angekündigte Änderung („ab Januar 15,99 €“) */
export function nextStep(entry: Entry, month: string): Step | null {
  const next = entry.steps.find((s) => s.from > month);
  return next && !(entry.ends_on && entry.ends_on < next.from) ? next : null;
}

export type Notice = { type: 'cancel' | 'end'; day: string; days: number; soon: boolean };

/** Kündigungsfrist und Ende, solange sie noch bevorstehen; die Frist ist wichtiger */
export function noticeOf(entry: Pick<FinanceRow, 'cancel_by' | 'ends_on'>, today: string): Notice | null {
  if (isOver(entry, today)) return null;
  const of = (type: Notice['type'], day: string | null): Notice | null => {
    if (!day || day < today) return null;
    const days = daysBetween(today, day);
    return { type, day, days, soon: days <= HINT_DAYS };
  };
  const cancel = of('cancel', entry.cancel_by);
  const end = of('end', entry.ends_on);
  // Eine ferne Frist darf ein nahes Ende nicht verdecken
  return end?.soon && !cancel?.soon ? end : (cancel ?? end);
}

export type CategoryGroup<T> = { key: string; name: string | null; sum: number; entries: T[] };

const collator = new Intl.Collator('de');

/** Nach Kategorie, die teuerste zuerst, „Ohne Kategorie“ am Ende. Groß-/Kleinschreibung zählt nicht. */
export function byCategory<T extends Entry & Pick<FinanceRow, 'category' | 'title'>>(entries: readonly T[], month: string): CategoryGroup<T>[] {
  const groups = new Map<string, T[]>();
  for (const e of entries) {
    const key = e.category ? nameKey(e.category) : '';
    groups.set(key, [...(groups.get(key) ?? []), e]);
  }
  const amount = (e: T) => twelfths(activeStep(e, month));
  return [...groups]
    .map(([key, list]) => ({
      key,
      name: key ? list[0]!.category : null,
      sum: monthlySum(list, month),
      entries: list.sort((a, b) => amount(b) - amount(a) || collator.compare(a.title, b.title)),
    }))
    .sort((a, b) => Number(!a.key) - Number(!b.key) || b.sum - a.sum || collator.compare(a.name ?? '', b.name ?? ''));
}

export type StepValues = { cents: number; every: Rhythm; due: string | null };

const makeStep = (from: string, { cents, every, due }: StepValues): Step => ({ from, cents, every, ...(due ? { due } : {}) });

export const firstSteps = (from: string, values: StepValues): Step[] => [makeStep(from, values)];

/** Ein Termin im Takt von `month`, dessen Monat lang genug ist: Der 31. bleibt der 31., auch wenn `month` kürzer ist */
function anchorIn(month: string, every: Rhythm, day: string): string {
  for (let i = 0; i < 4; i++) {
    const candidate = addMonths(month, -i * every);
    if (lastDay(candidate) >= Number(day.slice(8))) return dayIn(candidate, day);
  }
  return dayIn(month, day);
}

/** Neuer Rhythmus rückwirkend, Datum nicht angefasst: weiter am angezeigten Termin, mit dem gespeicherten Tag */
export const dueFromShown = (shown: string, every: Rhythm, stored: string): string => anchorIn(monthOf(shown), every, stored);

/** Neuer Rhythmus ab `from`, Datum nicht angefasst: weiter am nächsten Termin, den es ab dann bisher gegeben hätte */
export function dueInRhythm(old: Step, from: string, every: Rhythm): string | null {
  if (!old.due) return null;
  // Erster Termin bewusst weiter in der Zukunft: Davor gibt es auch im neuen Rhythmus keinen
  if (addMonths(monthOf(old.due), -old.every) >= from) return old.due;
  const next = nextDue({ kind: 'expense', steps: [{ ...old, from: from < old.from ? from : old.from }], ends_on: null }, from)?.day ?? old.due;
  let month = monthOf(next);
  while (month > from) month = addMonths(month, -every);
  return anchorIn(month, every, old.due);
}

/** Zieht `step` mit, wenn sich der Tag von `source` ändert? Nur im selben Takt: Bei „jährlich“ legt der Tag auch den Monat fest */
const sameBeat = (step: Step, source: Step): boolean =>
  step.every === source.every && (!step.due || !source.due || (monthIndex(step.due) - monthIndex(source.due)) % step.every === 0);

/** Nur der Tag ändert sich: ab der Stufe `from`, für die Stufe des angezeigten Termins und alle im selben Takt */
export const withNewDay = (steps: readonly Step[], from: string, source: Step, due: string | null): Step[] =>
  steps.map((s) => (s.from >= from && sameBeat(s, source) ? makeStep(s.from, { cents: s.cents, every: s.every, due }) : s));

/**
 * Betrag oder Rhythmus ändert sich ab einem Monat: Frühere Monate behalten den alten Wert, schon geplante spätere
 * Änderungen bleiben. Liegt der Monat vor der bearbeiteten Stufe, ersetzt die neue alles bis dorthin.
 */
export function changeFrom(steps: readonly Step[], edited: Step, from: string, values: StepValues): Step[] {
  const rest = steps.filter((s) => s.from !== from && !(s.from > from && s.from <= edited.from));
  return [...rest, makeStep(from, values)].sort((a, b) => (a.from < b.from ? -1 : 1));
}

/** Der alte Wert war falsch: Die Stufe wird berichtigt */
export const correct = (steps: readonly Step[], edited: Step, values: StepValues): Step[] =>
  steps.map((s) => (s.from === edited.from ? makeStep(s.from, values) : s));

export const isRhythm = (value: number): value is Rhythm => RHYTHMS.some((r) => r === value);

/** „1.234,56 €“ → 123456; null = keine gültige Eingabe */
export function parseEuro(input: string): number | null {
  const text = input.replace(/[\s€]/g, '');
  let plain: string;
  if (/^\d+(,\d{0,2})?$/.test(text)) plain = text.replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+(,\d{0,2})?$/.test(text)) plain = text.replaceAll('.', '').replace(',', '.');
  else if (/^\d+\.\d{0,2}$/.test(text)) plain = text;
  else return null;
  const cents = Math.round(Number(plain) * 100);
  return cents <= 999_999_999 ? cents : null;
}

/** 123456 → „1234,56“ zum Bearbeiten */
export const euroInput = (cents: number): string => (cents / 100).toFixed(2).replace('.', ',');
