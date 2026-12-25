import { describe, expect, it } from 'vitest';
import { amountText, check, inLargeUnit, isLoose, KITCHEN_UNITS, scale, summarize, type Amount, type CheckInput } from './amounts';

const a = (quantity: number | null, unit: string | null = null): Amount => ({ quantity, unit });
const run = (own: Amount[], input: Partial<CheckInput> = {}) => check({ own, others: [], stock: [], listed: [], staple: false, ...input });

describe('Mengenregel: Tabelle aus docs/VISION.md 6.4', () => {
  // Was der Tipp danach auf die Liste schreibt, prüft shopRecipe.test.ts
  const rows: [string, Amount[], Amount[], Amount[], string, Amount | null][] = [
    ['500 g Mehl, 1 kg da', [a(500, 'g')], [a(1, 'kg')], [], 'have', null],
    ['1,5 kg Kartoffeln, 750 g da', [a(1.5, 'kg')], [a(750, 'g')], [], 'need', a(750, 'g')],
    ['750 ml Milch, 0,5 l da', [a(750, 'ml')], [a(0.5, 'l')], [], 'need', a(250, 'ml')],
    ['500 g Mehl, 200 g da, 0,1 kg auf der Liste', [a(500, 'g')], [a(200, 'g')], [a(0.1, 'kg')], 'need', a(200, 'g')],
    ['200 g Milch, 1 l da', [a(200, 'g')], [a(1, 'l')], [], 'ask', a(200, 'g')],
    ['500 g Spaghetti, 1 Packung da', [a(500, 'g')], [a(1, 'Packung')], [], 'ask', a(500, 'g')],
    ['500 g Spaghetti, 200 g und 1 Packung da', [a(500, 'g')], [a(200, 'g'), a(1, 'Packung')], [], 'ask', a(300, 'g')],
    ['500 g Spaghetti, 600 g und 1 Packung da', [a(500, 'g')], [a(600, 'g'), a(1, 'Packung')], [], 'have', null],
    ['1 EL Öl, 1 l da', [a(1, 'EL')], [a(1, 'l')], [], 'ask', null],
    ['1 EL Zucker, 1 Stück da', [a(1, 'EL')], [a(1)], [], 'ask', null],
    ['1 EL Zucker, 1 g da', [a(1, 'EL')], [a(1, 'g')], [], 'ask', null],
    ['1 EL Zucker, ohne Menge da', [a(1, 'EL')], [a(null)], [], 'ask', null],
    ['1 Prise Zimt, nichts da', [a(1, 'Prise')], [], [], 'need', null],
    ['1 Prise Zimt, 1 Stück auf der Liste', [a(1, 'Prise')], [], [a(1)], 'have', null],
    ['1 Prise Zimt, ohne Menge auf der Liste', [a(1, 'Prise')], [], [a(null)], 'have', null],
    ['1,5 Zwiebeln, 1 da', [a(1.5)], [a(1)], [], 'need', a(1)],
    ['2 Zwiebeln, 1 Netz auf der Liste', [a(2)], [], [a(1, 'Netz')], 'ask', a(2)],
    ['500 g Mehl, ohne Menge auf der Liste', [a(500, 'g')], [], [a(null)], 'ask', a(500, 'g')],
    ['2 Zwiebeln, 1 Netz da, 1 auf der Liste', [a(2)], [a(1, 'Netz')], [a(1)], 'ask', a(1)],
    ['2 Zwiebeln und 100 g Zwiebeln, 5 da', [a(2), a(100, 'g')], [a(5)], [], 'ask', null],
    ['500 g Mehl, 500 g abgehakt', [a(500, 'g')], [], [a(500, 'g')], 'have', null],
  ];
  it.each(rows)('%s', (_, own, stock, listed, state, missing) => {
    const result = run(own, { stock, listed });
    expect(result.state).toBe(state);
    expect(result.missing).toEqual(missing);
  });
});

describe('Küchenmaße', () => {
  it.each(KITCHEN_UNITS)('%s wird nie gerechnet, auch nicht mit derselben Einheit', (unit) => {
    expect(isLoose(a(2, unit))).toBe(true);
    // im Vorrat nur ein kleiner Rest, auf der Liste nichts: nie „reicht“, nie eine Menge
    expect(run([a(5, unit)], { stock: [a(1, unit)] })).toMatchObject({ state: 'ask', missing: null });
    // als Bedarf eines anderen Gerichts
    expect(run([a(500, 'g')], { stock: [a(500, 'g')], others: [a(3, unit)] }).state).toBe('have');
    // im Vorrat oder auf der Liste
    expect(run([a(1)], { stock: [a(4, unit)] })).toMatchObject({ state: 'ask', missing: a(1) });
    expect(run([a(1)], { listed: [a(4, unit)] })).toMatchObject({ state: 'ask', missing: a(1) });
  });

  it('neben einer Menge zählt nur die Menge', () => {
    expect(run([a(200, 'ml'), a(2, 'EL')])).toMatchObject({ state: 'need', missing: a(200, 'ml') });
    expect(summarize([a(200, 'ml'), a(2, 'EL'), a(1, 'EL'), a(null)])).toEqual([a(200, 'ml'), a(3, 'EL')]);
  });
});

describe('Mehrere Gerichte', () => {
  it('teilen sich nicht denselben Vorrat', () => {
    expect(run([a(500, 'g')], { stock: [a(500, 'g')], others: [a(0.5, 'kg')] })).toMatchObject({ state: 'need', missing: a(500, 'g') });
    expect(run([a(500, 'g')], { stock: [a(700, 'g')], others: [a(500, 'g')] }).missing).toEqual(a(300, 'g'));
  });
  it('höchstens der eigene Bedarf', () => {
    expect(run([a(100, 'g')], { others: [a(5, 'kg')] }).missing).toEqual(a(100, 'g'));
  });
  it('anderes Gericht mit nicht vergleichbarer Menge: prüfen, wenn der Vorrat sonst reichte', () => {
    expect(run([a(2)], { stock: [a(3)], others: [a(100, 'g')] })).toMatchObject({ state: 'ask', because: 'others', missing: null });
    expect(run([a(2)], { others: [a(100, 'g')] }).state).toBe('need');
    expect(run([a(2)], { listed: [a(2)], others: [a(100, 'g')] }).state).toBe('have');
  });
});

describe('Runden', () => {
  it('erst am Ende, immer auf, ohne Rechenrest', () => {
    expect(run([a(0.1, 'Dose'), a(0.2, 'Dose')], { stock: [a(0.3, 'Dose')] }).state).toBe('have');
    expect(run([a(0.1, 'kg'), a(0.2, 'kg')]).missing).toEqual(a(300, 'g'));
    expect(run([a(1.1), a(2.2)], { stock: [a(0.3)] }).missing).toEqual(a(3));
    expect(run([scale(a(1), 4, 3), scale(a(1), 4, 3), scale(a(1), 4, 3)]).missing).toEqual(a(4));
    expect(run([a(333.34, 'g')]).missing).toEqual(a(334, 'g'));
    expect(run([a(0.5, 'Packung')]).missing).toEqual(a(1, 'Packung'));
  });
  it('„Stück“ und ohne Einheit sind dasselbe', () => {
    expect(run([a(2, 'Stück')], { stock: [a(2)] }).state).toBe('have');
  });
  it('nur gleiche Einheit mit gleicher Einheit', () => {
    expect(run([a(2, 'Dose')], { stock: [a(1, 'Dose')] }).missing).toEqual(a(1, 'Dose'));
    expect(run([a(2, 'Dose')], { stock: [a(5, 'Packung')] })).toMatchObject({ state: 'ask', missing: a(2, 'Dose') });
  });
});

it('„Haben wir immer da“ kommt nie auf die Liste', () => {
  expect(run([a(500, 'g')], { staple: true })).toMatchObject({ state: 'staple', missing: null });
});

it('Anzeige', () => {
  expect(amountText(a(1500, 'g'))).toBe('1,5 kg');
  expect(amountText(a(0.25, 'l'))).toBe('250 ml');
  expect(amountText(scale(a(250, 'g'), 1, 3))).toBe('83 g');
  expect(amountText(scale(a(2), 1, 3))).toBe('0,67');
  expect(amountText(a(2, 'Zehe'))).toBe('2 Zehen');
  expect(amountText(a(null))).toBe('');
  expect(amountText(a(0.001))).toBe('0,01');
  expect(inLargeUnit({ quantity: 1500, unit: 'ml' })).toEqual(a(1.5, 'l'));
  expect(inLargeUnit({ quantity: 999, unit: 'g' })).toEqual(a(999, 'g'));
});
