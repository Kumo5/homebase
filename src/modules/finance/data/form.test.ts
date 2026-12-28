import { describe, expect, it } from 'vitest';
import { amountIn, debitsIn, nextDue } from './finance';
import { categoryOptions, changedValues, changeMonths, emptyForm, firstLater, formErrors, formFrom, inputFrom, startOf, stepsFrom, withRhythm, type FinanceForm } from './form';
import type { FinanceInput } from './repository';
import { stepsSchema, type Rhythm, type Step } from './tables';

const DEC = '2026-12-01';
const step = (from: string, cents: number, every: Rhythm = 1, due?: string): Step => ({ from, cents, every, ...(due ? { due } : {}) });
const input = (steps: Step[], more: Partial<FinanceInput> = {}): FinanceInput => ({
  kind: 'expense', title: 'Strom', category: null, steps, once_on: null, ends_on: null, cancel_by: null, notes: null, visibility: 'private', ...more,
});
/** öffnet, ändert, speichert */
const edit = (steps: Step[], values: Partial<FinanceForm>, more: Partial<FinanceInput> = {}, month = DEC) => {
  const start = startOf(input(steps, more), month)!;
  return stepsFrom(start, { ...formFrom(start), ...values }, month);
};
const create = (values: Partial<FinanceForm>, month = DEC) => stepsFrom(null, { ...emptyForm('expense'), amount: '5', ...values }, month);
const days = (steps: Step[], from = DEC, to = '2027-12-31') => debitsIn({ kind: 'expense', steps, ends_on: null }, from, to).map((d) => d.day);
const amounts = (steps: Step[], months: string[]) => months.map((m) => amountIn({ kind: 'expense', steps, ends_on: null }, m));

describe('Eintragen', () => {
  it('Monatliches: nur für mich, ohne Datum, zählt sofort; ein Tag ist freiwillig', () => {
    const form = { ...emptyForm('expense'), title: 'Miete', amount: '850' };
    expect(formErrors(null, form, DEC)).toEqual({});
    expect(inputFrom(null, form, DEC)).toMatchObject({ visibility: 'private', steps: [step(DEC, 85000)] });
    expect(create({ day: '15' })).toEqual([step(DEC, 500, 1, '2026-12-15')]);
  });

  it('Selteneres braucht den Monat; der Tag steht sonst auf dem 1.; der laufende Monat zählt mit', () => {
    const form = { ...emptyForm('expense'), title: 'Auto', amount: '5', every: 12 as const };
    expect(Object.keys(formErrors(null, form, DEC))).toEqual(['slot']);
    expect(formErrors(null, { ...form, slot: '0' }, DEC)).toEqual({});
    expect(create({ every: 12, slot: '0' })).toEqual([step(DEC, 500, 12, '2027-01-01')]);
    expect(create({ every: 12, slot: '11', day: '5' })).toEqual([step(DEC, 500, 12, '2026-12-05')]);
    expect(days(create({ every: 3, slot: '0', day: '15' }))).toEqual(['2027-01-15', '2027-04-15', '2027-07-15', '2027-10-15']);
    expect(days(create({ every: 6, slot: '5' }))).toEqual(['2026-12-01', '2027-06-01', '2027-12-01']);
  });

  it('der 31. geht in kurzen Monaten nicht verloren und zählt nicht früher', () => {
    const steps = create({ every: 3, slot: '1', day: '31' });
    expect(days(steps)).toEqual(['2027-02-28', '2027-05-31', '2027-08-31', '2027-11-30']);
    const start = startOf(input(steps), DEC)!;
    expect([start.slot, start.day]).toEqual(['1', '31']);
    expect(days(create({ day: '31' }, '2027-02-01'), '2027-02-01', '2027-04-30')).toEqual(['2027-02-28', '2027-03-31', '2027-04-30']);
    // Jährlich im Februar gibt es höchstens den 29.
    expect(nextDue({ kind: 'expense', steps: create({ every: 12, slot: '1', day: '31' }), ends_on: null }, '2028-01-01')?.day).toBe('2028-02-29');
  });
});

describe('Bearbeiten', () => {
  it('Öffnen und Speichern ohne Änderung lässt alles genau so', () => {
    for (const steps of [
      [step('2026-01-01', 100, 1, '2026-01-31'), step('2027-06-01', 200, 12, '2026-01-31')],
      [step(DEC, 100, 12)],
      [step('2026-01-01', 100, 3, '2027-08-31')],
      [step('2027-05-01', 100, 6, '2026-02-28')],
    ]) {
      const value = input(steps, { category: 'Energie', notes: 'a', ends_on: '2020-01-01' });
      const start = startOf(value, DEC)!;
      expect(inputFrom(start, formFrom(start), DEC)).toEqual(value);
    }
  });

  it('neuer Betrag sofort: ab diesem Monat, frühere behalten den alten; der gespeicherte Tag bleibt', () => {
    const old = step('2026-01-01', 100, 1, '2026-01-31');
    expect(edit([old], { amount: '2' })).toEqual([old, step(DEC, 200, 1, '2026-01-31')]);
  });

  it('erst diesen Monat, noch gar nicht begonnen oder schon beendet: Der Betrag wird ersetzt', () => {
    expect(edit([step(DEC, 100)], { amount: '2' })).toEqual([step(DEC, 200)]);
    expect(edit([step('2027-01-01', 100)], { amount: '2' })).toEqual([step('2027-01-01', 200)]);
    expect(edit([step('2026-01-01', 100)], { amount: '2' }, { ends_on: '2026-11-30' })).toEqual([step('2026-01-01', 200)]);
  });

  it('neuer Betrag später: davor und schon Geplantes unberührt, gleicher Monat ersetzt', () => {
    const old = [step('2026-01-01', 1099), step('2027-03-01', 1299)];
    expect(amounts(edit(old, { amount: '20', changeMonth: '2027-02-01' }), [DEC, '2027-02-01', '2027-03-01'])).toEqual([1099, 2000, 1299]);
    expect(amounts(edit(old, { amount: '20', changeMonth: '2027-03-01' }), [DEC, '2027-02-01', '2027-03-01'])).toEqual([1099, 1099, 2000]);
    expect(edit(old, { removed: ['2027-03-01'] })).toEqual([old[0]]);
    expect(amounts(edit(old, { amount: '20', removed: ['2027-03-01'] }), [DEC, '2027-03-01'])).toEqual([2000, 2000]);
  });

  it('nur der Tag: gilt ohne Frage, Monat und Jahr bleiben, ein bewusst späterer Anfang rückt nicht vor', () => {
    const later = [step(DEC, 100, 3, '2027-07-15')];
    const start = startOf(input(later), DEC)!;
    expect(firstLater(start, formFrom(start), DEC)).toBe('2027-07-01');
    expect(changedValues(start, { ...formFrom(start), day: '20' })).toBe(false);
    expect(edit(later, { day: '20' })).toEqual([step(DEC, 100, 3, '2027-07-20')]);
    // Februar 2028 bewusst später, Tag 31: kein Ersatztermin im August davor
    expect(days(edit([step(DEC, 100, 3, '2028-02-15')], { day: '31' }), DEC, '2028-03-31')).toEqual(['2028-02-29']);
    expect(days(edit([step(DEC, 100, 3, '2027-02-15')], { day: '31' }))).toEqual(['2027-02-28', '2027-05-31', '2027-08-31', '2027-11-30']);
    expect(edit([step(DEC, 100, 1, '2026-12-05')], { day: '' })).toEqual([step(DEC, 100)]);
  });

  it('neuer Tag: Geplantes im selben Takt zieht mit, anderes behält seinen Termin', () => {
    const now = step('2026-01-01', 100, 1, '2026-01-31');
    const yearly = step('2027-06-01', 9000, 12, '2027-06-15');
    expect(edit([now, step('2027-06-01', 200, 1, '2026-01-31')], { day: '5' }).map((s) => s.due)).toEqual(['2026-01-05', '2026-01-05']);
    expect(edit([now, yearly], { day: '5' })[1]).toEqual(yearly);
    // Nur der Betrag ist neu: der eigene Tag der geplanten Stufe bleibt
    const own = step('2027-06-01', 200, 1, '2027-06-20');
    expect(edit([now, own], { amount: '3' })).toEqual([now, step(DEC, 300, 1, '2026-01-31'), own]);
    // Ab August: Die geplante Stufe im Juni behält ihren Tag
    expect(edit([now, own], { amount: '3', day: '7', changeMonth: '2027-08-01' }).map((s) => s.due)).toEqual(['2026-01-31', '2027-06-20', '2026-01-07']);
  });

  it('anderer Monat: ab dem nächsten passenden, der gespeicherte Beginn rückt nach vorn', () => {
    expect(edit([step('2026-01-01', 100, 12, '2026-03-05')], { slot: '0' })).toEqual([step('2026-01-01', 100, 12, '2027-01-05')]);
    const moved = edit([step('2027-02-01', 100, 12)], { slot: '0' });
    expect(moved).toEqual([step('2027-01-01', 100, 12, '2027-01-01')]);
    expect(amounts(moved, ['2027-01-01', '2028-01-01'])).toEqual([100, 100]);
    // Ersatztermin für den 31. liegt im August, der Beginn richtet sich nach dem gewählten Februar
    expect(edit([step('2027-05-01', 100, 3)], { slot: '1', day: '31' })).toEqual([step('2027-02-01', 100, 3, '2026-08-31')]);
  });

  it('neuer Rhythmus: Der Monat ist Pflicht, außer er fehlte schon vorher', () => {
    const start = startOf(input([step('2026-01-01', 4500)]), DEC)!;
    const yearly = { ...formFrom(start), ...withRhythm(start, formFrom(start), 12), amount: '540' };
    expect(formErrors(start, yearly, DEC).slot).toBeTruthy();
    const steps = stepsFrom(start, { ...yearly, slot: '0' }, DEC);
    expect(steps).toEqual([step('2026-01-01', 4500), step(DEC, 54000, 12, '2027-01-01')]);
    expect(amounts(steps, [DEC, '2027-01-01', '2027-02-01'])).toEqual([null, 54000, null]);
    const missing = startOf(input([step(DEC, 9600, 12)]), DEC)!;
    expect(formErrors(missing, { ...formFrom(missing), notes: 'x' }, DEC)).toEqual({});
    expect(formErrors(missing, { ...formFrom(missing), every: 3 }, DEC).slot).toBeTruthy();
  });

  it('neuer Rhythmus erst später: davor bleibt alles, auch der Beginn', () => {
    const steps = edit([step('2027-02-01', 100)], { every: 12, slot: '0', changeMonth: '2027-03-01' });
    expect(steps).toEqual([step('2027-02-01', 100), step('2027-03-01', 100, 12, '2028-01-01')]);
  });

  it('Rhythmus umstellen im Formular: Eindeutiges bleibt, zurück gilt wieder das Gespeicherte', () => {
    const start = startOf(input([step(DEC, 100, 12, '2027-11-05')]), DEC)!;
    const form = formFrom(start);
    const quarterly = { ...form, ...withRhythm(start, form, 3) };
    expect(quarterly.slot).toBe('1');
    expect(withRhythm(start, quarterly, 6).slot).toBe('');
    expect(withRhythm(start, quarterly, 12).slot).toBe('10');
    expect(withRhythm(start, form, 1).slot).toBe('');
    expect(edit([step(DEC, 100, 12, '2027-11-05')], { every: 1, slot: '' })).toEqual([step(DEC, 100, 1, '2026-12-05')]);
  });

  it('jedes Ergebnis passt zu den Regeln der Datenbank', () => {
    const olds = [[step('2026-01-01', 1)], [step('2027-03-01', 1, 6, '2027-05-31')], [step('2026-01-01', 1, 3, '2026-02-28'), step('2027-02-01', 2, 12, '2027-02-28'), step('2027-09-01', 3)]];
    for (const steps of olds) for (const every of [1, 3, 6, 12] as const) for (const slot of every === 1 ? [''] : ['0', String(every - 1)]) for (const day of ['', '1', '31']) for (const amount of ['0,01', '9']) for (const changeMonth of ['', '2027-04-01', '2027-09-01'])
      expect(stepsSchema.safeParse(edit(steps, { every, slot, day, amount, changeMonth })).success).toBe(true);
  });

  it('Änderung erst nach dem Ende: Meldung; „Sofort“ geht', () => {
    const start = startOf(input([step('2026-01-01', 100)], { ends_on: '2027-02-20' }), DEC)!;
    const form = { ...formFrom(start), amount: '2' };
    expect(formErrors(start, { ...form, changeMonth: '2027-03-01' }, DEC).steps).toBeTruthy();
    expect(formErrors(start, form, DEC)).toEqual({});
    expect(changeMonths(start, DEC).slice(0, 2)).toEqual(['2027-01-01', '2027-02-01']);
  });

  it('fehlt der Monat, geht keine geplante Änderung und kein Tag verloren', () => {
    const planned = step('2027-06-01', 200, 12, '2027-06-15');
    const steps = [step('2026-01-01', 100, 12), planned];
    const start = startOf(input(steps), DEC)!;
    expect(formErrors(start, { ...formFrom(start), notes: 'neu' }, DEC)).toEqual({});
    expect(formErrors(start, { ...formFrom(start), day: '15' }, DEC).slot).toBeTruthy();
    // Der Monat gehört zur heutigen Stufe, die geplante behält ihren
    expect(edit(steps, { slot: '2', day: '15' })[1]).toEqual(planned);
  });

  it('meldet fehlende Angaben und IBAN; ein Ende in der Vergangenheit ist erlaubt', () => {
    const form = { ...emptyForm('expense'), notes: 'DE89 3704 0044 0532 0130 00', ends_on: '2026-01-01' };
    expect(Object.keys(formErrors(null, form, DEC)).sort()).toEqual(['amount', 'notes', 'title']);
  });

  it('Kategorien: eigene Schreibweise zuerst, keine Doppelten, je Art getrennt', () => {
    const options = categoryOptions('expense', [{ kind: 'expense', category: 'wohnen' }, { kind: 'income', category: 'Trinkgeld' }]);
    expect(options).toContain('wohnen');
    expect(options).not.toContain('Wohnen');
    expect(options).not.toContain('Trinkgeld');
  });
});
