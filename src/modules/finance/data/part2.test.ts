import { describe, expect, it } from 'vitest';
import { calendarMoney, hasCalendarDay, moneyLines } from './calendar';
import { axisOf, budgetFor, byCategory, debitsIn, nextDue, onceCents, summary, yearOf } from './finance';
import { categoryOptions, changedValues, emptyForm, formErrors, formFrom, inputFrom, startOf } from './form';
import type { FinanceInput } from './repository';
import { financeWriteSchema, type FinanceRow, type Step } from './tables';

const DEC = '2026-12-01';
const today = '2026-12-25';
const step = (from: string, cents: number, every: Step['every'] = 1, due?: string): Step => ({ from, cents, every, ...(due ? { due } : {}) });
let n = 0;
const entry = (kind: FinanceRow['kind'], steps: Step[], more: Partial<FinanceRow> = {}) =>
  ({ id: `e${++n}`, kind, steps, once_on: null, ends_on: null, cancel_by: null, category: null, title: 'x', visibility: 'private', ...more }) as FinanceRow;
const once = (kind: FinanceRow['kind'], day: string, cents: number, more: Partial<FinanceRow> = {}) =>
  entry(kind, [step(`${day.slice(0, 7)}-01`, cents)], { once_on: day, ...more });

describe('Frei verfügbar mit Budgets und Einmaligem', () => {
  const list = [
    entry('income', [step(DEC, 255000)]),
    entry('expense', [step(DEC, 76698)]),
    entry('budget', [step(DEC, 42000)], { category: 'Geschenke' }),
    once('income', '2026-12-08', 21000),
    once('expense', '2026-12-09', 32000),
    once('expense', '2026-12-18', 4500, { category: 'Geschenke' }),
  ];

  it('zieht Budgets voll ab und verrechnet sie nicht mit Einmaligem', () => {
    expect(summary(list, DEC)).toEqual({ income: 255000, fixed: 76698, budgets: 42000, once: -15500, free: 120802 });
  });

  it('Einmaliges zählt nur in seinem Monat, nie bei den Fixkosten', () => {
    expect(summary(list, '2027-01-01')).toMatchObject({ fixed: 76698, budgets: 42000, once: 0, free: 136302 });
    expect(summary(list, '2026-11-01')).toEqual({ income: 0, fixed: 0, budgets: 0, once: 0, free: 0 });
    expect(byCategory([list[4]!], DEC)[0]!.sum).toBe(0);
  });

  it('Betrag 0 wird nicht zu −0', () => {
    expect(Object.is(onceCents(once('expense', today, 0)), 0)).toBe(true);
  });

  it('nächste Abbuchung: Einmaliges nur, solange es bevorsteht', () => {
    expect(nextDue(once('expense', '2026-12-31', 500), today)).toEqual({ day: '2026-12-31', cents: 500 });
    expect(nextDue(once('expense', '2026-12-24', 500), today)).toBeNull();
  });
});

describe('Budget-Hinweis', () => {
  const gifts = entry('budget', [step(DEC, 5000)], { title: 'Geschenke', category: 'Geschenke' });
  it('findet das Budget ohne Groß-/Kleinschreibung, nur in Monaten, in denen es gilt', () => {
    expect(budgetFor([gifts], 'geschenke', DEC)).toBe(gifts);
    expect(budgetFor([gifts], 'Geschenke', '2026-11-01')).toBeNull();
    expect(budgetFor([{ ...gifts, ends_on: '2026-12-31' }], 'Geschenke', '2027-01-01')).toBeNull();
    expect(budgetFor([gifts], 'Abos', DEC)).toBeNull();
    expect(budgetFor([gifts], '', DEC)).toBeNull();
    expect(budgetFor([entry('expense', [step(DEC, 1)], { category: 'Geschenke' })], 'Geschenke', DEC)).toBeNull();
  });
  it('Budgets stehen bei Ausgaben zur Wahl, bei Einnahmen nicht', () => {
    expect(categoryOptions('expense', [gifts])).toContain('Geschenke');
    expect(categoryOptions('income', [gifts])).not.toContain('Geschenke');
  });
});

describe('Abbuchungen im Zeitraum', () => {
  it('monatlich am 31., vierteljährlich, Betrag je Stufe, nicht vor dem ersten Termin und nicht nach dem Ende', () => {
    const monthly = entry('expense', [step(DEC, 100, 1, '2026-12-31'), step('2027-02-01', 200, 1, '2026-12-31')], { ends_on: '2027-03-30' });
    expect(debitsIn(monthly, '2026-01-01', '2027-12-31')).toEqual([
      { day: '2026-12-31', cents: 100 },
      { day: '2027-01-31', cents: 100 },
      { day: '2027-02-28', cents: 200 },
    ]);
    const quarterly = entry('expense', [step(DEC, 100, 3, '2027-02-15')]);
    expect(debitsIn(quarterly, DEC, '2027-08-31').map((d) => d.day)).toEqual(['2027-02-15', '2027-05-15', '2027-08-15']);
    expect(debitsIn(quarterly, '2027-05-16', '2027-08-14')).toEqual([]);
    expect(debitsIn(entry('expense', [step(DEC, 100)]), DEC, '2027-12-31')).toEqual([]);
  });

  it('stimmt mit „nächste Abbuchung“ überein', () => {
    const e = entry('expense', [step(DEC, 100, 6, '2026-08-31')]);
    expect(debitsIn(e, today, '2027-12-31')[0]).toEqual(nextDue(e, today));
  });
});

describe('Jahr', () => {
  it('zählt den Takt zurück bis „gilt ab“; Jährliches nur in seinem Monat; Einmaliges extra', () => {
    const rent = entry('expense', [step(DEC, 48000, 1, '2027-01-01')]);
    const car = entry('expense', [step(DEC, 38400, 12, '2027-01-01')]);
    const { months, undated } = yearOf([rent, car, once('expense', '2026-12-09', 32000), entry('budget', [step(DEC, 9)]), entry('income', [step(DEC, 9)])], DEC);
    expect(months).toHaveLength(12);
    expect(months[0]).toMatchObject({ month: DEC, fixed: 48000, once: 32000 });
    expect(months[1]).toMatchObject({ fixed: 86400, once: 0 });
    expect(months[1]!.special.map((s) => s.entry)).toEqual([car]);
    expect(months[11]).toMatchObject({ month: '2027-11-01', fixed: 48000, special: [] });
    expect(undated).toEqual([]);
  });

  it('ohne Abbuchungstag: Monatliches zählt, Jährliches wird gemeldet', () => {
    const [monthly, yearly] = [entry('expense', [step(DEC, 100)]), entry('expense', [step(DEC, 1200, 12)])];
    const { months, undated } = yearOf([monthly, yearly], DEC);
    expect(months.map((m) => m.fixed)).toEqual(Array(12).fill(100));
    expect(undated).toEqual([yearly]);
  });

  it('Ende vor dem Abbuchungstag: in diesem Monat geht nichts mehr ab', () => {
    const { months } = yearOf([entry('expense', [step(DEC, 100, 1, '2026-12-15')], { ends_on: '2027-01-10' })], DEC);
    expect(months.slice(0, 3).map((m) => m.fixed)).toEqual([100, 0, 0]);
  });

  it('Achse: runde Schritte, höchstens vier', () => {
    for (const max of [1, 999, 1001, 70387, 108987, 250000, 999_999_999]) {
      const { top, lines } = axisOf(max);
      expect(lines.length).toBeLessThanOrEqual(4);
      expect(top).toBeGreaterThanOrEqual(max);
      expect(lines.at(-1)).toBe(top);
      expect(lines.every((l) => /^[125]0+$/.test(String(l - (lines.indexOf(l) ? lines[lines.indexOf(l) - 1]! : 0))))).toBe(true);
    }
    expect(axisOf(108987).lines).toEqual([50000, 100000, 150000]);
    expect(axisOf(0).lines).toEqual([]);
  });
});

describe('Kalender', () => {
  const bill = (title: string, visibility: FinanceRow['visibility'] = 'private') => entry('expense', [step(DEC, 100, 1, '2027-01-01')], { title, visibility });

  it('zeigt Ausgaben und Fristen, keine Einnahmen und Budgets, regelmäßig höchstens ein Jahr voraus', () => {
    const phone = entry('expense', [step(DEC, 1499, 1, '2027-01-20')], { title: 'Handy', cancel_by: '2027-01-10' });
    const far = once('expense', '2029-05-01', 5);
    const rows = [phone, far, once('income', '2027-01-05', 5), entry('income', [step(DEC, 5, 1, '2027-01-05')]), entry('budget', [step(DEC, 5)])];
    expect(calendarMoney(rows, '2027-01-01', '2027-01-31', today).map((e) => [e.day, e.type])).toEqual([['2027-01-10', 'cancel'], ['2027-01-20', 'debit']]);
    const all = calendarMoney(rows, '2000-01-01', '2200-12-31', today);
    expect(all.at(-1)!.row).toBe(far);
    expect(all.filter((e) => e.row === phone && e.type === 'debit')).toHaveLength(12);
  });

  it('ohne Tag und Frist erscheint nichts', () => {
    expect(hasCalendarDay(entry('expense', [step(DEC, 1)]))).toBe(false);
    expect(hasCalendarDay(entry('income', [step(DEC, 1, 1, today)]))).toBe(false);
    expect([bill('A'), once('expense', today, 1), entry('expense', [step(DEC, 1)], { cancel_by: today })].every(hasCalendarDay)).toBe(true);
  });

  it('fasst ab drei Abbuchungen zusammen, je Topf getrennt; Fristen bleiben einzeln', () => {
    const entries = calendarMoney([bill('A'), bill('B'), bill('C'), bill('D', 'household'), entry('expense', [step(DEC, 1)], { cancel_by: '2027-01-01' })], '2027-01-01', '2027-01-01', today);
    const lines = moneyLines(entries);
    expect(lines.map((l) => [l.pot, l.group?.length ?? l.entry!.type])).toEqual([['private', 'cancel'], ['private', 3], ['household', 'debit']]);
    expect(moneyLines(calendarMoney([bill('A'), bill('B'), bill('D', 'household')], '2027-01-01', '2027-01-01', today))).toHaveLength(3);
  });
});

describe('Formular für Einmaliges und Budgets', () => {
  const valid = (input: FinanceInput) => financeWriteSchema.safeParse({ ...input, moved_to_private: false, deleted_at: null }).success;

  it('Einmaliges: nur Datum und Betrag, keine Reste aus anderen Feldern', () => {
    const form = { ...emptyForm('expense', DEC, today), title: 'Reifen', amount: '320', once_on: '2027-02-09', cancel_by: '2027-01-01', ends_on: '2020-01-01', due: 'x' };
    expect(formErrors(null, form, DEC)).toEqual({});
    const input = inputFrom(null, form, DEC);
    expect(input).toMatchObject({ once_on: '2027-02-09', ends_on: null, cancel_by: null, steps: [{ from: '2027-02-01', cents: 32000, every: 1 }] });
    expect(valid(input)).toBe(true);
    expect(formErrors(null, { ...form, once_on: '' }, DEC).once_on).toBeTruthy();
  });

  it('Einmaliges öffnen und speichern ändert nichts; neuer Betrag fragt nicht „ab wann“', () => {
    const value: FinanceInput = { kind: 'expense', title: 'Reifen', category: null, steps: [step('2026-01-01', 32000)], once_on: '2026-12-09', ends_on: null, cancel_by: null, notes: null, visibility: 'private' };
    const start = startOf(value, today, DEC)!;
    const form = formFrom(start, DEC);
    expect(inputFrom(start, form, DEC)).toEqual(value);
    expect(changedValues(start, { ...form, amount: '1' })).toBe(false);
    expect(inputFrom(start, { ...form, amount: '1' }, DEC).steps).toEqual([step(DEC, 100)]);
  });

  it('Budget: „Wofür?“ ist Pflicht und wird Bezeichnung und Kategorie', () => {
    const form = { ...emptyForm('budget', DEC), amount: '300' };
    expect(formErrors(null, form, DEC)).toEqual({ category: expect.any(String) });
    const input = inputFrom(null, { ...form, category: 'Lebensmittel' }, DEC);
    expect(input).toMatchObject({ kind: 'budget', title: 'Lebensmittel', category: 'Lebensmittel', once_on: null });
    expect(valid(input)).toBe(true);
  });

  it('Budget mit eigener Bezeichnung behält sie beim Ändern des Betrags, frühere Monate den alten Betrag', () => {
    const value: FinanceInput = { kind: 'budget', title: 'Wocheneinkauf', category: 'Lebensmittel', steps: [step('2026-06-01', 30000)], once_on: null, ends_on: null, cancel_by: null, notes: null, visibility: 'private' };
    const start = startOf(value, today, DEC)!;
    const form = formFrom(start, DEC);
    expect(inputFrom(start, form, DEC)).toEqual(value);
    const next = inputFrom(start, { ...form, amount: '320' }, DEC);
    expect(next).toMatchObject({ title: 'Wocheneinkauf', steps: [step('2026-06-01', 30000), step('2027-01-01', 32000)] });
  });
});
