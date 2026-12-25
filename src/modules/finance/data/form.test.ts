import { describe, expect, it } from 'vitest';
import { categoryOptions, changedValues, changeMonths, emptyForm, formErrors, formFrom, inputFrom, startMonths, startOf, stepsFrom } from './form';
import { nextDue } from './finance';
import type { FinanceInput } from './repository';
import type { Step } from './tables';

const today = '2027-02-10';
const month = '2027-02-01';
const input = (steps: Step[], more: Partial<FinanceInput> = {}): FinanceInput => ({
  kind: 'expense', title: 'Strom', category: null, steps, once_on: null, ends_on: null, cancel_by: null, notes: null, visibility: 'private', ...more,
});
const open = (value: FinanceInput) => {
  const start = startOf(value, today, month)!;
  return { start, form: formFrom(start, month) };
};
const base: Step[] = [{ from: '2026-01-01', cents: 100, every: 1, due: '2026-01-31' }];

describe('Formular', () => {
  it('Neues: nur für mich, ab diesem Monat', () => {
    const form = { ...emptyForm('expense', month), title: 'Miete', amount: '850', due: '2027-03-01' };
    expect(formErrors(null, form, month)).toEqual({});
    expect(inputFrom(null, form, month)).toMatchObject({ visibility: 'private', steps: [{ from: month, cents: 85000, every: 1, due: '2027-03-01' }] });
  });

  it('Öffnen und Speichern ohne Änderung lässt alles genau so (der 31. bleibt der 31.)', () => {
    const value = input([...base, { from: '2027-06-01', cents: 200, every: 12, due: '2026-01-31' }], { category: 'Energie', notes: 'a' });
    const { start, form } = open(value);
    expect(form.due).toBe('2027-02-28');
    expect(inputFrom(start, form, month)).toEqual(value);
  });

  it('neuer Betrag: vorbelegt ab dem nächsten Monat, der Tag bleibt', () => {
    const { start, form } = open(input(base));
    const changed = { ...form, amount: '1,50' };
    expect(changedValues(start, changed)).toBe(true);
    expect(stepsFrom(start, changed, month)).toEqual([base[0], { from: '2027-03-01', cents: 150, every: 1, due: '2026-01-31' }]);
    expect(stepsFrom(start, { ...changed, mode: 'fix' }, month)).toEqual([{ ...base[0], cents: 150 }]);
  });

  it('nur der Tag geändert: keine Frage, gilt sofort', () => {
    const { start, form } = open(input(base));
    const changed = { ...form, due: '2027-03-15' };
    expect(changedValues(start, changed)).toBe(false);
    expect(stepsFrom(start, changed, month)).toEqual([{ ...base[0], due: '2027-03-15' }]);
  });

  it('neuer Tag: gleicher Rhythmus zieht mit, die geplante jährliche Zahlung behält ihren Monat', () => {
    const later: Step = { from: '2027-06-01', cents: 10000, every: 12, due: '2027-06-15' };
    const yearly = open(input([...base, later]));
    expect(stepsFrom(yearly.start, { ...yearly.form, due: '2027-03-01' }, month)[1]).toEqual(later);
    const monthly = open(input([...base, { ...later, every: 1 }]));
    const steps = stepsFrom(monthly.start, { ...monthly.form, amount: '2', due: '2027-03-01' }, month);
    expect(steps.map((s) => s.due)).toEqual(['2026-01-31', '2027-03-01', '2027-03-01']);
  });

  it('der angezeigte Termin stammt aus einer späteren Stufe: der neue Tag landet dort', () => {
    const now: Step = { from: '2026-01-01', cents: 100, every: 12, due: '2026-01-10' };
    const { start, form } = open(input([now, { from: '2027-06-01', cents: 50, every: 1, due: '2027-06-20' }]));
    expect(form.due).toBe('2027-06-20');
    expect(stepsFrom(start, { ...form, due: '2027-06-25' }, month)).toEqual([now, { from: '2027-06-01', cents: 50, every: 1, due: '2027-06-25' }]);
    expect(stepsFrom(start, { ...form, due: '' }, month)[1]).not.toHaveProperty('due');
  });

  it('neuer Betrag und Tag ab August: die geplante Stufe im Juni behält ihren Tag', () => {
    const june: Step = { from: '2027-06-01', cents: 200, every: 1, due: '2026-01-15' };
    const { start, form } = open(input([{ ...june, from: '2026-01-01' }, june]));
    const steps = stepsFrom(start, { ...form, amount: '3', due: '2027-02-20', changeMonth: '2027-08-01' }, month);
    expect(steps.map((s) => s.due)).toEqual(['2026-01-15', '2026-01-15', '2027-02-20']);
  });

  it('zwei jährliche Stufen in verschiedenen Monaten: die spätere bleibt', () => {
    const later: Step = { from: '2027-04-01', cents: 200, every: 12, due: '2027-09-05' };
    const { start, form } = open(input([{ from: '2026-01-01', cents: 100, every: 12, due: '2026-03-05' }, later]));
    expect(stepsFrom(start, { ...form, due: '2027-03-08' }, month)).toEqual([{ from: '2026-01-01', cents: 100, every: 12, due: '2027-03-08' }, later]);
  });

  it('neuer Rhythmus, Datum unberührt: der erste Termin passt zum gewählten Monat', () => {
    const next = (old: Step, every: Step['every'], mode: 'from' | 'fix' = 'from') => {
      const { start, form } = open(input([old]));
      const steps = stepsFrom(start, { ...form, every, mode }, month);
      const day = (from: string) => nextDue({ kind: 'expense', steps, ends_on: null }, from)?.day;
      return [day('2027-03-01'), day('2027-04-01')];
    };
    const yearly: Step = { from: '2026-01-01', cents: 100, every: 12, due: '2026-11-05' };
    expect(next(base[0]!, 12)).toEqual(['2027-03-31', '2028-03-31']);
    expect(next(base[0]!, 3)).toEqual(['2027-03-31', '2027-06-30']);
    expect(next(yearly, 1)).toEqual(['2027-03-05', '2027-04-05']);
    // Berichtigt: weiter genau am angezeigten Termin
    expect(next(yearly, 1, 'fix')).toEqual(['2027-11-05', '2027-11-05']);
    expect(next({ from: '2026-12-01', cents: 1, every: 1, due: '2026-12-27' }, 12, 'fix')).toEqual(['2028-02-27', '2028-02-27']);
    const later: Step = { from: '2026-12-01', cents: 1, every: 1, due: '2027-06-15' };
    expect(next(later, 3, 'fix')[0]).toBe('2027-06-15');
    expect(next(later, 3)[0]).toBe('2027-06-15');
    expect(next(yearly, 3)).toEqual(['2027-05-05', '2027-05-05']);
    // vierteljährlich am 31.: Juni hat 30 Tage, Dezember wieder 31
    const { start, form } = open(input(base));
    const steps = stepsFrom(start, { ...form, every: 3, changeMonth: '2027-06-01' }, month);
    expect(nextDue({ kind: 'expense', steps, ends_on: null }, '2027-06-01')?.day).toBe('2027-06-30');
    expect(nextDue({ kind: 'expense', steps, ends_on: null }, '2027-10-01')?.day).toBe('2027-12-31');
  });

  it('Änderung erst nach dem Ende: Meldung statt stiller Wirkungslosigkeit', () => {
    const { start, form } = open(input(base, { ends_on: '2027-02-20' }));
    expect(formErrors(start, { ...form, amount: '2' }, month).steps).toBeTruthy();
    expect(formErrors(start, { ...form, amount: '2', mode: 'fix' }, month)).toEqual({});
  });

  it('geplante Änderung entfernen', () => {
    const { start, form } = open(input([...base, { from: '2027-06-01', cents: 200, every: 1 }]));
    expect(stepsFrom(start, { ...form, removed: ['2027-06-01'] }, month)).toEqual(base);
  });

  it('„Gilt ab“ bleibt vor der zweiten Stufe, Änderungen liegen nach Beginn', () => {
    const { start, form } = open(input([...base, { from: '2026-06-01', cents: 200, every: 1 }]));
    expect(startMonths(start, month).at(-1)).toBe('2026-05-01');
    expect(changeMonths(start, form, month)[0]).toBe('2026-07-01');
    expect(stepsFrom(start, { ...form, from: '2025-11-01' }, month)[0]!.from).toBe('2025-11-01');
  });

  it('noch nicht Begonnenes lässt sich verschieben und ändern', () => {
    const { start, form } = open(input([{ from: '2027-05-01', cents: 100, every: 1 }]));
    const moved = { ...form, from: '2027-08-01', amount: '2' };
    expect(stepsFrom(start, moved, month).map((s) => [s.from, s.cents])).toEqual([['2027-08-01', 100], ['2027-09-01', 200]]);
  });

  it('meldet fehlende Angaben, IBAN und ein Ende vor dem Anfang', () => {
    const form = { ...emptyForm('expense', month), notes: 'DE89 3704 0044 0532 0130 00', ends_on: '2026-01-01' };
    expect(Object.keys(formErrors(null, form, month)).sort()).toEqual(['amount', 'ends_on', 'notes', 'title']);
  });

  it('Kategorien: eigene Schreibweise zuerst, keine Doppelten, je Art getrennt', () => {
    const options = categoryOptions('expense', [{ kind: 'expense', category: 'wohnen' }, { kind: 'income', category: 'Trinkgeld' }]);
    expect(options).toContain('wohnen');
    expect(options).not.toContain('Wohnen');
    expect(options).not.toContain('Trinkgeld');
  });
});
