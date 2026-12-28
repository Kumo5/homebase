import { nameKey } from '@/shared/catalog/names';
import { addDays, daysBetween } from '@/shared/lib/days';
import { RHYTHMS, type FinanceRow, type Rhythm, type Step } from './tables';

/**
 * Rechnen mit Einnahmen und Fixkosten. Monate stehen als ihr erster Tag („2026-12-01“), Beträge in ganzen Cent.
 * Zwei Sichten (docs/VISION.md 6.3b): `amountIn` und `summary` rechnen einen echten Monat für die Übersicht. `nextDue` und `debitsIn` kennen Tage
 * und beginnen erst mit „gilt ab“; daran hängt der Kalender.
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

/** Welche Stufe gilt in diesem Monat (für die Termine)? Der letzte Monat gehört noch ganz dazu. */
export function activeStep(entry: Entry, month: string): Step | null {
  if (entry.once_on) return null;
  return entry.ends_on && entry.ends_on < month ? null : stepAt(entry.steps, month);
}

export const isOver = (entry: Pick<Entry, 'ends_on'>, today: string): boolean => entry.ends_on !== null && entry.ends_on < today;

export const perMonth = (step: Step): number => Math.round(step.cents / step.every);

export const onceIn = (entry: Pick<Entry, 'once_on'>, month: string): boolean => Boolean(entry.once_on) && monthOf(entry.once_on!) === month;

/**
 * Was der Eintrag in diesem Monat kostet oder bringt, ohne Vorzeichen; null = kommt in diesem Monat nicht. Monatliches zählt immer, auch ohne Tag und
 * auch vor „gilt ab“. Selteneres zählt voll, aber nur, wenn es wirklich gebucht wird, genau wie im Kalender.
 */
export function amountIn(entry: Entry, month: string): number | null {
  if (entry.once_on) return onceIn(entry, month) ? entry.steps[0]!.cents : null;
  if (entry.ends_on && entry.ends_on < month) return null;
  const step = currentStep(entry.steps, month);
  // Budgets sind monatlich; ein anderer Rhythmus käme nur über einen Import
  if (step.every === 1 || entry.kind === 'budget') return perMonth(step);
  return debitsIn(entry, month, addDays(addMonths(month, 1), -1))[0]?.cents ?? null;
}

const sumIn = (entries: readonly Entry[], month: string): number => entries.reduce((sum, e) => sum + (amountIn(e, month) ?? 0), 0);

/** Selten, aber ohne Datum: In welchem Monat es kommt, muss erst eingetragen werden. Die App rät nicht. */
export function missesMonth(entry: Entry, month: string): boolean {
  if (entry.once_on || entry.kind === 'budget' || (entry.ends_on && entry.ends_on < month)) return false;
  const step = currentStep(entry.steps, month);
  return step.every > 1 && !step.due;
}

/**
 * „Monatlich zurücklegen“: seltene Ausgaben auf den Monat umgerechnet, der größte Anteil zuerst. Es zählt, was bei der nächsten Abbuchung fällig ist;
 * kommt keine mehr, fällt der Eintrag weg. Reine Info, wird nirgends abgezogen.
 */
export function reserveOf<T extends Entry>(entries: readonly T[], month: string): { cents: number; entries: T[] } {
  const parts = entries.flatMap((entry) => {
    if (entry.kind !== 'expense' || entry.once_on || currentStep(entry.steps, month).every === 1) return [];
    const due = nextDue(entry, month);
    if (!due && !missesMonth(entry, month)) return [];
    const step = currentStep(entry.steps, due ? monthOf(due.day) : month);
    return step.every > 1 && step.cents ? [{ entry, cents: perMonth(step) }] : [];
  });
  parts.sort((a, b) => b.cents - a.cents);
  return { cents: parts.reduce((sum, p) => sum + p.cents, 0), entries: parts.map((p) => p.entry) };
}

/** Mit Vorzeichen: Einnahmen plus, Ausgaben minus */
export const onceCents = (entry: Entry): number => (entry.kind === 'income' ? 1 : -1) * entry.steps[0]!.cents || 0;

export type Summary = {
  income: number;
  fixed: number;
  /** fest eingeplant; ob sie in `free` abgezogen sind, entscheidet der Schalter */
  budgets: number;
  /** Einmaliges dieses Monats, Einnahmen minus Ausgaben */
  once: number;
  free: number;
};

/** Ein echter Monat: Einnahmen − Fixkosten (− Budgets, wenn eingeschaltet) ± Einmaliges */
export function summary(entries: readonly Entry[], month: string, withBudgets: boolean): Summary {
  const of = (kind: Kind) => sumIn(entries.filter((e) => e.kind === kind && !e.once_on), month);
  const [income, fixed, budgets] = [of('income'), of('expense'), of('budget')];
  const once = entries.filter((e) => onceIn(e, month)).reduce((sum, e) => sum + onceCents(e), 0);
  return { income, fixed, budgets, once, free: income - fixed - (withBudgets ? budgets : 0) + once };
}

/**
 * Was Kachel und Widget zeigen: der eigene Topf; ohne eigene Einträge steht der gemeinsame vorn. Vermischt werden sie nie.
 * `isPrivate` = nur für einen selbst zu sehen (Schloss).
 */
export function frontPot<E extends Entry & { visibility: string }>({ personal, entries }: { personal: boolean; entries: readonly E[] }, month: string, withBudgets: boolean) {
  const own = personal ? [...entries] : entries.filter((e) => e.visibility === 'private');
  const shared = personal ? [] : entries.filter((e) => e.visibility === 'household');
  const main = own.length ? own : shared;
  return { own, shared, main, isPrivate: main === own && !personal, isShared: main === shared && main.length > 0, free: summary(main, month, withBudgets).free };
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

/** Die nächste Abbuchung jeder Ausgabe, früheste zuerst */
export const upcoming = (entries: readonly FinanceRow[], today: string) =>
  entries
    .flatMap((entry) => {
      const due = entry.kind === 'expense' ? nextDue(entry, today) : null;
      return due ? [{ entry, ...due }] : [];
    })
    .sort((a, b) => (a.day === b.day ? a.entry.title.localeCompare(b.entry.title, 'de') : a.day < b.day ? -1 : 1));

/** Budget im selben Topf für diese Kategorie, das in dem Monat gilt (nur für einen Hinweis im Formular) */
export function budgetFor<T extends Pick<FinanceRow, 'kind' | 'steps' | 'ends_on' | 'category' | 'title'>>(entries: readonly T[], category: string, month: string): T | null {
  const key = nameKey(category);
  if (!key) return null;
  return entries.find((e) => e.kind === 'budget' && [e.category, e.title].some((name) => name && nameKey(name) === key) && amountIn(e, month) !== null) ?? null;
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

/** Fristen und Enden, die bald kommen, nächste zuerst */
export const soonNotices = (entries: readonly FinanceRow[], today: string) =>
  entries
    .flatMap((entry) => {
      const notice = noticeOf(entry, today);
      return notice?.soon ? [{ entry, notice }] : [];
    })
    .sort((a, b) => a.notice.days - b.notice.days);

export type CategoryGroup = { key: string; name: string | null; sum: number };

/** Fixkosten dieses Monats nach Kategorie, die teuerste zuerst, „Ohne Kategorie“ am Ende. Groß-/Kleinschreibung zählt nicht. */
export function byCategory(entries: readonly (Entry & Pick<FinanceRow, 'category'>)[], month: string): CategoryGroup[] {
  const groups = new Map<string, CategoryGroup>();
  for (const e of entries) {
    const cents = e.kind === 'expense' && !e.once_on ? amountIn(e, month) : null;
    if (!cents) continue;
    const key = e.category ? nameKey(e.category) : '';
    groups.set(key, { key, name: groups.get(key)?.name ?? e.category, sum: (groups.get(key)?.sum ?? 0) + cents });
  }
  return [...groups.values()].sort((a, b) => Number(!a.key) - Number(!b.key) || b.sum - a.sum || (a.name ?? '').localeCompare(b.name ?? '', 'de'));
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

/** Der erste Monat ab `from`, in dem es im Takt kommt. `slot` = Monat im Takt, Januar = 0 (jährlich 0–11, vierteljährlich 0–2) */
export const slotMonth = (from: string, every: Rhythm, slot: number): string => addMonths(from, (((slot - monthIndex(from)) % every) + every) % every);

export const slotOf = (day: string, every: Rhythm): number => monthIndex(day) % every;

/** Termin am `day`. in diesem Takt. Ist der Monat zu kurz, steht er in einem früheren, längeren, damit der 31. nicht verloren geht. */
export const dueAt = (month: string, every: Rhythm, day: number): string => anchorIn(month, every, `0000-00-${String(day).padStart(2, '0')}`);

/** Bis zu welchem Tag man wählen kann: jährlich so viele, wie der Monat hat (Februar 29) */
export const maxDay = (every: Rhythm, slot: number | null): number => (every === 12 && slot !== null ? lastDay(addMonths('2028-01-01', slot)) : 31);

/**
 * Nur der Tag ist neu: Monat und Jahr des gespeicherten Termins bleiben. Liegt er bewusst später als `next`, darf er nicht nach vorn rücken, auch
 * nicht als Ersatztermin für den 31.
 */
export const withDay = (due: string, every: Rhythm, day: number, next: string): string =>
  every > 1 && monthOf(due) > next ? dayIn(due, `0000-00-${String(day).padStart(2, '0')}`) : dueAt(monthOf(due), every, day);

/**
 * Zieht `step` mit, wenn sich der Tag von `source` ändert? Nur im selben Takt: Bei „jährlich“ legt der Tag auch den Monat fest. Hat `source`
 * noch keinen Termin, behält eine spätere Stufe ihren eigenen.
 */
const sameBeat = (step: Step, source: Step): boolean =>
  step.every === source.every && (!step.due || (Boolean(source.due) && (monthIndex(step.due) - monthIndex(source.due!)) % step.every === 0));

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
