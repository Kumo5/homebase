import { describe, expect, it } from 'vitest';
import {
  addMonths, byCategory, changeFrom, correct, euroInput, frontPot, monthlySum, nextDue, nextStep, noticeOf, parseEuro, stepAt, summary, withNewDay,
} from './finance';
import { containsIban } from './iban';
import { stepsSchema, type FinanceRow, type Step } from './tables';

const step = (from: string, cents: number, every: Step['every'] = 1, due?: string): Step => ({ from, cents, every, ...(due ? { due } : {}) });
const entry = (kind: FinanceRow['kind'], steps: Step[], more: Partial<FinanceRow> = {}) =>
  ({ kind, steps, ends_on: null, cancel_by: null, category: null, title: 'x', ...more }) as FinanceRow;
const DEC = '2026-12-01';

describe('Rechnen im Monat', () => {
  it('Monate über den Jahreswechsel', () => {
    expect(addMonths(DEC, 1)).toBe('2027-01-01');
    expect(addMonths('2027-01-01', -13)).toBe('2025-12-01');
  });

  it('„gilt ab“: vorher der alte Betrag, vor dem ersten Monat nichts', () => {
    const steps = [step('2026-06-01', 1299), step('2027-01-01', 1599)];
    expect(stepAt(steps, '2026-05-01')).toBeNull();
    expect(stepAt(steps, DEC)?.cents).toBe(1299);
    expect(stepAt(steps, '2027-01-01')?.cents).toBe(1599);
  });

  it('rechnet auf den Monat um und rundet erst die Summe', () => {
    const yearly = entry('expense', [step(DEC, 100, 12)]);
    // 3 × 8,333 Cent = 25, einzeln gerundet wären es 24
    expect(monthlySum([yearly, yearly, yearly], DEC)).toBe(25);
    expect(monthlySum([entry('expense', [step(DEC, 9000, 3)]), entry('expense', [step(DEC, 6000, 6)])], DEC)).toBe(4000);
  });

  it('frei = Einnahmen − Fixkosten − Budgets, auch negativ', () => {
    const list = [entry('income', [step(DEC, 100_00)]), entry('expense', [step(DEC, 150_00)]), entry('budget', [step(DEC, 20_00)])];
    expect(summary(list, DEC)).toEqual({ income: 100_00, fixed: 150_00, budgets: 20_00, once: 0, free: -70_00 });
  });

  it('Kachel und Widget: der eigene Topf vorn, ohne eigene Einträge der gemeinsame; vermischt wird nie', () => {
    const mine = entry('income', [step(DEC, 100_00)], { visibility: 'private' });
    const ours = entry('income', [step(DEC, 900_00)], { visibility: 'household' });
    expect(frontPot({ personal: false, entries: [mine, ours] }, DEC)).toMatchObject({ free: 100_00, isPrivate: true, isShared: false });
    expect(frontPot({ personal: false, entries: [ours] }, DEC)).toMatchObject({ free: 900_00, isPrivate: false, isShared: true });
    expect(frontPot({ personal: true, entries: [ours] }, DEC)).toMatchObject({ free: 900_00, isPrivate: false, isShared: false });
    expect(frontPot({ personal: false, entries: [] }, DEC)).toMatchObject({ main: [], isPrivate: false, isShared: false });
  });

  it('der Endmonat zählt noch ganz, danach nichts mehr', () => {
    const e = entry('expense', [step('2026-01-01', 500)], { ends_on: '2026-12-10' });
    expect(monthlySum([e], DEC)).toBe(500);
    expect(monthlySum([e], '2027-01-01')).toBe(0);
  });

  it('fasst Kategorien ohne Groß-/Kleinschreibung zusammen, teuerste zuerst, ohne Kategorie am Ende', () => {
    const list = [
      entry('expense', [step(DEC, 9999)]),
      entry('expense', [step(DEC, 100)], { category: 'Abos' }),
      entry('expense', [step(DEC, 200)], { category: 'abos' }),
      entry('expense', [step(DEC, 900)], { category: 'Wohnen' }),
    ];
    expect(byCategory(list, DEC).map((g) => [g.key, g.sum])).toEqual([['wohnen', 900], ['abos', 300], ['', 9999]]);
  });
});

describe('Nächste Buchung', () => {
  const today = '2026-12-24';
  it('monatlich, heute zählt mit', () => {
    expect(nextDue(entry('expense', [step(DEC, 5, 1, '2026-01-24')]), today)?.day).toBe('2026-12-24');
    expect(nextDue(entry('expense', [step(DEC, 5, 1, '2026-01-23')]), today)?.day).toBe('2027-01-23');
  });

  it('der 31. wird im Februar der 28. und danach wieder der 31.', () => {
    const e = entry('expense', [step(DEC, 5, 1, '2026-12-31')]);
    expect(nextDue(e, '2027-02-01')?.day).toBe('2027-02-28');
    expect(nextDue(e, '2027-03-01')?.day).toBe('2027-03-31');
    expect(nextDue(e, '2028-02-01')?.day).toBe('2028-02-29');
  });

  it('jährlich im richtigen Monat, auch wenn der Tag weit zurückliegt oder weit vorn', () => {
    expect(nextDue(entry('expense', [step('2020-01-01', 5, 12, '2020-03-15')]), today)?.day).toBe('2027-03-15');
    expect(nextDue(entry('expense', [step(DEC, 5, 12, '2029-03-15')]), today)?.day).toBe('2029-03-15');
  });

  it('nimmt den Betrag, der dann gilt, und endet mit „läuft bis“', () => {
    const steps = [step(DEC, 100, 1, '2026-12-01'), step('2027-01-01', 200, 1, '2026-12-01')];
    expect(nextDue(entry('expense', steps), today)).toEqual({ day: '2027-01-01', cents: 200 });
    expect(nextDue(entry('expense', steps, { ends_on: '2026-12-31' }), today)).toBeNull();
    expect(nextDue(entry('expense', [step(DEC, 100)]), today)).toBeNull();
  });
});

describe('Hinweise', () => {
  it('30 Tage vorher, abgelaufene Frist fällt weg', () => {
    expect(noticeOf({ cancel_by: '2027-01-10', ends_on: null }, '2026-12-24')).toEqual({ type: 'cancel', day: '2027-01-10', days: 17, soon: true });
    expect(noticeOf({ cancel_by: '2027-03-10', ends_on: null }, '2026-12-24')?.soon).toBe(false);
    expect(noticeOf({ cancel_by: '2026-12-23', ends_on: null }, '2026-12-24')).toBeNull();
    expect(noticeOf({ cancel_by: '2027-06-01', ends_on: '2027-01-03' }, '2026-12-24')?.type).toBe('end');
    expect(noticeOf({ cancel_by: '2026-12-01', ends_on: '2026-12-31' }, '2026-12-24')?.type).toBe('end');
  });

  it('angekündigte Änderung nur, wenn es den Eintrag dann noch gibt', () => {
    const steps = [step(DEC, 1), step('2027-02-01', 2)];
    expect(nextStep(entry('expense', steps), DEC)?.cents).toBe(2);
    expect(nextStep(entry('expense', steps, { ends_on: '2027-01-15' }), DEC)).toBeNull();
  });
});

describe('Ändern', () => {
  const steps = [step('2026-01-01', 100), step('2026-06-01', 200), step('2027-03-01', 300)];
  const edited = steps[1]!;
  it('ab einem Monat: Früheres und schon Geplantes bleibt', () => {
    const next = changeFrom(steps, edited, '2027-01-01', { cents: 250, every: 1, due: null });
    expect(next.map((s) => [s.from, s.cents])).toEqual([['2026-01-01', 100], ['2026-06-01', 200], ['2027-01-01', 250], ['2027-03-01', 300]]);
    expect(stepsSchema.safeParse(next).success).toBe(true);
  });
  it('gleicher Monat ersetzt, statt doppelt zu stehen', () => {
    expect(changeFrom(steps, edited, '2027-03-01', { cents: 9, every: 1, due: null }).map((s) => s.cents)).toEqual([100, 200, 9]);
  });
  it('berichtigen ändert nur diese Stufe; ein neuer Tag gilt auch für Späteres', () => {
    expect(correct(steps, edited, { cents: 5, every: 1, due: null }).map((s) => s.cents)).toEqual([100, 5, 300]);
    expect(withNewDay(steps, edited.from, edited, '2027-01-05').map((s) => s.due)).toEqual([undefined, '2027-01-05', '2027-01-05']);
  });
});

describe('Beträge lesen', () => {
  it.each([['13,99', 1399], ['1.234,56 €', 123456], ['1.234', 123400], ['13.99', 1399], ['0', 0], ['19,9', 1990], ['0,07', 7], ['1 000', 100000]])('%s', (text, cents) => {
    expect(parseEuro(text)).toBe(cents);
  });
  it.each(['', '-5', 'abc', '1,234', '1.23.4', '12,345', '10000000,00'])('„%s“ geht nicht', (text) => {
    expect(parseEuro(text)).toBeNull();
  });
  it('hin und zurück', () => expect(parseEuro(euroInput(7))).toBe(7));
});

describe('IBAN', () => {
  it.each(['DE89 3704 0044 0532 0130 00', 'Miete de89370400440532013000 Danke', 'DE00-1234-5678-9012-3456-78', 'AT61 1904 3002 3457 3201', 'GB29NWBK60161331926819', 'NL91 ABNA 0417 1643 00', 'IBANDE89370400440532013000', 'KontoDE89370400440532013000', 'RS35260005601001611379'])('erkennt %s', (text) => {
    expect(containsIban(text)).toBe(true);
  });
  it.each([null, '', 'Miete Wohnung 12', 'Kundennummer 1234567890123456', 'Vertrag DE-2024-11', 'Gemeinde 0123 4567 8901 2345 6789', 'Kunde 12345678901234567890', 'Internet und Handy, Vertrag 0171 2345678, seit 12.03.2024'])('lässt %s durch', (text) => {
    expect(containsIban(text)).toBe(false);
  });
});
