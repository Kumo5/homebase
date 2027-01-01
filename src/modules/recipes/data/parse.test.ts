import { describe, expect, it } from 'vitest';
import type { ItemRow } from '@/shared/catalog/tables';
import { nameKey } from '@/shared/catalog/names';
import { parseIngredient, parseIngredients } from './parseIngredient';
import { parseRecipe } from './parseRecipe';
import { matchName } from './similar';
import { cleanTags, cleanUrl, stepsOf } from './text';

describe('Zutatenzeile', () => {
  const rows: [string, string, number | null, string | null, string | null][] = [
    ['400 g Mehl', 'Mehl', 400, 'g', null],
    ['400g Mehl', 'Mehl', 400, 'g', null],
    ['3/4 l Milch', 'Milch', 0.75, 'l', null],
    ['¾ l Milch', 'Milch', 0.75, 'l', null],
    ['1 1/2 TL Backpulver', 'Backpulver', 1.5, 'TL', null],
    ['1½ Zwiebeln', 'Zwiebeln', 1.5, null, null],
    ['4 Eier', 'Eier', 4, null, null],
    ['1 EL Öl', 'Öl', 1, 'EL', null],
    ['2 Esslöffel Olivenöl', 'Olivenöl', 2, 'EL', null],
    ['1 gestr. EL Zucker', 'Zucker', 1, 'EL', 'gestrichen'],
    ['1 gehäufter Teelöffel Kakao', 'Kakao', 1, 'TL', 'gehäuft'],
    ['2 Prisen Salz', 'Salz', 2, 'Prise', null],
    ['1 Prise Salz', 'Salz', 1, 'Prise', null],
    ['eine Prise Zucker', 'Zucker', 1, 'Prise', null],
    ['1 Msp. Zimt', 'Zimt', 1, 'Messerspitze', null],
    ['3 Zehen Knoblauch', 'Knoblauch', 3, 'Zehe', null],
    ['2 Knoblauchzehen', 'Knoblauch', 2, 'Zehe', null],
    ['1 Knoblauchzehe(n), gepresst', 'Knoblauch', 1, 'Zehe', 'gepresst'],
    ['1 Tasse Reis', 'Reis', 1, 'Tasse', null],
    ['1 Schuss Sahne', 'Sahne', 1, 'Schuss', null],
    ['1 Handvoll Basilikum', 'Basilikum', 1, 'Handvoll', null],
    ['1 Hand voll Basilikum', 'Basilikum', 1, 'Handvoll', null],
    ['1 Zwiebel, fein gewürfelt', 'Zwiebel', 1, null, 'fein gewürfelt'],
    ['2 große Zwiebeln', 'Zwiebeln', 2, null, 'groß'],
    ['2 Zwiebel(n)', 'Zwiebeln', 2, null, null],
    ['1 Dose/n Tomaten, stückige', 'Tomaten', 1, 'Dose', 'stückige'],
    ['1 Dose Tomaten (400 g)', 'Tomaten', 1, 'Dose', '400 g'],
    ['1 Pck. Vanillezucker', 'Vanillezucker', 1, 'Packung', null],
    ['1 Päckchen Backpulver', 'Backpulver', 1, 'Packung', null],
    ['1 Bund Petersilie', 'Petersilie', 1, 'Bund', null],
    ['2 Scheiben Toast', 'Toast', 2, 'Scheibe', null],
    ['200 ml Milch 3,5 %', 'Milch 3,5 %', 200, 'ml', null],
    ['ca. 500 g Kartoffeln', 'Kartoffeln', 500, 'g', null],
    ['1.500 g Kartoffeln', 'Kartoffeln', 1500, 'g', null],
    ['1.500 kg Kartoffeln', 'Kartoffeln', 1.5, 'kg', null],
    ['1.5 kg Kartoffeln', 'Kartoffeln', 1.5, 'kg', null],
    ['500 gr Mehl', 'Mehl', 500, 'g', null],
    ['2 cl Rum', 'Rum', 20, 'ml', null],
    ['1 Pfund Hackfleisch', 'Hackfleisch', 500, 'g', null],
    ['Mehl 400 g', 'Mehl', 400, 'g', null],
    ['Mehl: 400 g', 'Mehl', 400, 'g', null],
    ['etwas Salz', 'Salz', null, null, null],
    ['Salz', 'Salz', null, null, null],
    ['Salz nach Geschmack', 'Salz', null, null, 'nach Geschmack'],
    ['Butter für die Form', 'Butter', null, null, 'für die Form'],
    ['- 2 Eier', 'Eier', 2, null, null],
    ['zwei Eier', 'Eier', 2, null, null],
    ['eine halbe Zitrone', 'Zitrone', 0.5, null, null],
    ['2 St. Paprika', 'Paprika', 2, null, null],
    ['1 TL, gestr. Salz', 'Salz', 1, 'TL', 'gestrichen'],
    ['2 EL, gehäuft Mehl', 'Mehl', 2, 'EL', 'gehäuft'],
    ['1 Teelöffel, gestrichen Natron', 'Natron', 1, 'TL', 'gestrichen'],
    ['1 TL, knapp Salz', 'Salz', 1, 'TL', 'knapp'],
    ['1 EL, leicht gehäuft Zucker', 'Zucker', 1, 'EL', 'gehäuft'],
    ['1 gr. Dose Tomaten', 'Tomaten', 1, 'Dose', 'groß'],
    ['2 x 400 g Tomaten', 'Tomaten', 800, 'g', null],
    ['2 Dosen à 400 g Tomaten', 'Tomaten', 2, 'Dose', 'à 400 g'],
    ['2 Pck. Puddingpulver à 37 g', 'Puddingpulver', 2, 'Packung', 'à 37 g'],
    ['Mehl Type 405', 'Mehl Type 405', null, null, null],
    ['500 g Mehl Type 405', 'Mehl Type 405', 500, 'g', null],
    ['1 Pkt. Vanillezucker', 'Vanillezucker', 1, 'Packung', null],
    ['1 m.-große Zwiebel(n)', 'Zwiebeln', 1, null, 'mittelgroß'],
    ['n. B. Salz', 'Salz', null, null, 'nach Belieben'],
    ['evtl. 1 EL Honig', 'Honig', 1, 'EL', 'eventuell'],
    ['1 000 g Mehl', 'Mehl', 1000, 'g', null],
    ['2 Portionen Reis', 'Reis', 2, 'Portion', null],
  ];
  it.each(rows)('%s', (line, name, quantity, unit, note) => {
    expect(parseIngredient(line)).toEqual({ name, quantity, unit, note, question: null });
  });

  it('„2–3“ und „gr.“ werden gefragt', () => {
    const range = parseIngredient('2–3 Zwiebeln, gewürfelt')!;
    expect(range).toMatchObject({ name: 'Zwiebeln', quantity: 3, note: 'gewürfelt' });
    expect(range.question).toMatchObject({ kind: 'range', options: [{ quantity: 2, note: 'gewürfelt' }, { quantity: 3 }] });
    expect(parseIngredient('1 500 g Mehl')!.question!.options.map((o) => [o.quantity, o.unit])).toEqual([[1500, 'g'], [500, 'g']]);
    expect(parseIngredient('200 - 250 g Mehl')!.question!.options.map((o) => [o.quantity, o.unit])).toEqual([[200, 'g'], [250, 'g']]);
    expect(parseIngredient('2 gr. Zwiebeln')).toMatchObject({
      name: 'Zwiebeln',
      question: { kind: 'gr', options: [{ quantity: 2, unit: null, note: 'groß' }, { quantity: 2, unit: 'g', note: null }] },
    });
  });

  it('„Salz und Pfeffer“ sind zwei Zutaten, „Senf und Honig“ bleibt ganz', () => {
    expect(parseIngredients('Salz und Pfeffer').map((i) => i.name)).toEqual(['Salz', 'Pfeffer']);
    expect(parseIngredients('Salz & Pfeffer, frisch gemahlen').map((i) => [i.name, i.note])).toEqual([['Salz', 'frisch gemahlen'], ['Pfeffer', 'frisch gemahlen']]);
    expect(parseIngredients('Salz, Pfeffer, Muskat').map((i) => [i.name, i.note])).toEqual([['Salz', null], ['Pfeffer', null], ['Muskat', null]]);
    expect(parseIngredients('Salz, Pfeffer und Ölsardinen').map((i) => i.name)).toEqual(['Salz', 'Pfeffer', 'Ölsardinen']);
    expect(parseIngredients('Salz, Pfeffer, 1 Prise Zucker').map((i) => [i.name, i.quantity])).toEqual([['Salz', null], ['Pfeffer', null], ['Zucker', 1]]);
    expect(parseIngredients('n. B. Salz und Pfeffer').map((i) => [i.name, i.note])).toEqual([['Salz', 'nach Belieben'], ['Pfeffer', 'nach Belieben']]);
    expect(parseIngredients('2 x 2-3 EL Milch')[0]).toMatchObject({ name: 'Milch', quantity: 6, unit: 'EL' });
    expect(parseIngredients('Rote Grütze').map((i) => i.name)).toEqual(['Rote Grütze']);
  });

  it('leer oder nur Zeichen ist keine Zutat', () => {
    expect(parseIngredient('  ')).toBeNull();
    expect(parseIngredient('•')).toBeNull();
  });
});

describe('Rezepttext', () => {
  it('ohne Überschriften, wie in der Vorschau', () => {
    const r = parseRecipe(
      'Pfannkuchen (für 4 Personen)\n\n400 g Mehl\n3/4 l Milch\n4 Eier\n1 Zwiebel, fein gewürfelt\n1 Prise Salz\n\nMehl, Milch, Eier und Salz glatt rühren.\nIn heißem Öl portionsweise ausbacken.',
    );
    expect(r).toMatchObject({ title: 'Pfannkuchen', servings: 4, minutes: null, sourceUrl: null });
    expect(r.ingredients.map((i) => i.name)).toEqual(['Mehl', 'Milch', 'Eier', 'Zwiebel', 'Salz']);
    expect(stepsOf(r.instructions)).toEqual(['Mehl, Milch, Eier und Salz glatt rühren.', 'In heißem Öl portionsweise ausbacken.']);
  });

  it('mit Überschriften, Abschnitten, Zeiten, Link und Schrittnummern', () => {
    const r = parseRecipe(
      'Apfelkuchen\nhttps://www.example.com/apfelkuchen?x=1\nArbeitszeit: 30 Min.\nGesamtzeit: 1 Std. 20 Min.\nZutaten für 12 Portionen\nFür den Teig:\n250\u00a0g Mehl\n125 g Butter\nFür den Belag:\n1 kg\tÄpfel\nZimt\nZubereitung\n1. 2 Eier verquirlen und dazugeben.\nSchritt 2\nBei 180 °C 40 Minuten backen.',
    );
    expect(r).toMatchObject({ title: 'Apfelkuchen', servings: 12, minutes: 80, sourceUrl: 'https://www.example.com/apfelkuchen?x=1' });
    expect(r.ingredients.map((i) => [i.section, i.name, i.quantity, i.unit])).toEqual([
      ['Für den Teig', 'Mehl', 250, 'g'],
      ['Für den Teig', 'Butter', 125, 'g'],
      ['Für den Belag', 'Äpfel', 1, 'kg'],
      ['Für den Belag', 'Zimt', null, null],
    ]);
    expect(stepsOf(r.instructions)).toEqual(['2 Eier verquirlen und dazugeben.', 'Bei 180 °C 40 Minuten backen.']);
  });

  it('Schritte, die mit „Zutaten“ beginnen, bleiben Schritte', () => {
    const a = parseRecipe('Brot\nZutaten:\n500 g Mehl\nZubereitung\nDie Zutaten vermengen und kneten.\nTeig 1 Stunde gehen lassen.\nBei 250 °C backen.');
    expect(a.ingredients.map((i) => i.name)).toEqual(['Mehl']);
    expect(stepsOf(a.instructions)).toEqual(['Die Zutaten vermengen und kneten.', 'Teig 1 Stunde gehen lassen.', 'Bei 250 °C backen.']);
    const b = parseRecipe('Waffeln\n250 g Mehl\n3 Eier\nZubereitung:\nZutaten der Reihe nach verrühren\nZutaten für Teig verrühren\nim Waffeleisen backen');
    expect(b.ingredients.map((i) => i.name)).toEqual(['Mehl', 'Eier']);
    expect(stepsOf(b.instructions)).toHaveLength(3);
  });

  it('alles in einer Zeile, Abschnitt ohne Doppelpunkt, Portionen als Zutat, halbe Stunden', () => {
    const a = parseRecipe('Teig\nZutaten: 200 g Mehl, 3 Eier, 1 Zwiebel, fein gehackt, 0,5 l Milch, 1 Prise Salz\nVerrühren.');
    expect(a.ingredients.map((i) => [i.name, i.quantity, i.note])).toEqual([['Mehl', 200, null], ['Eier', 3, null], ['Zwiebel', 1, 'fein gehackt'], ['Milch', 0.5, null], ['Salz', 1, null]]);
    expect(stepsOf(a.instructions)).toEqual(['Verrühren.']);
    const b = parseRecipe('Curry\nDauer: 1,5 Stunden\nZutaten für 3 Personen:\n2 Portionen Reis\nFür die Soße\n200 ml Sahne\nZutaten für den Salat:\n1 Gurke\nZubereitung\nKochen.');
    expect(b).toMatchObject({ servings: 3, minutes: 90 });
    expect(b.ingredients.map((i) => [i.section, i.name])).toEqual([[null, 'Reis'], ['Für die Soße', 'Sahne'], ['Für den Salat', 'Gurke']]);
    for (const [text, minutes] of [['1 1/2 Std.', 90], ['½ Stunde', 30], ['1½ Stunden', 90], ['1 Std. 20 Min.', 80], ['45 Min.', 45]] as const) {
      expect(parseRecipe(`X\nDauer: ${text}\n1 Ei`).minutes).toBe(minutes);
    }
  });

  it.each(['Die Zutaten:', 'Zutaten für 2 große Bleche', 'Zutaten für etwa 12 Muffins', 'Zutaten für eine Springform Ø 26 cm', 'Zutaten (4 Personen)', 'Zutatenliste'])('„%s“ ist eine Überschrift', (head) => {
    const r = parseRecipe(`Kuchen\n${head}\nSalz\n200 g Mehl\nZubereitung\nBacken.`);
    expect(r.ingredients.map((i) => i.name)).toEqual(['Salz', 'Mehl']);
    expect(r.instructions).toBe('Backen.');
  });

  it('Portionen vor dem Titel; viele Leerzeichen bremsen nicht', () => {
    expect(parseRecipe('4 Portionen\nLasagne\n200 g Mehl')).toMatchObject({ title: 'Lasagne', servings: 4 });
    const begin = performance.now();
    parseRecipe(`X\n1${' '.repeat(30000)}y\n2${'\t'.repeat(9000)}z`);
    expect(performance.now() - begin).toBeLessThan(500);
  });

  it('Menge und Name in getrennten Zeilen', () => {
    const r = parseRecipe('Suppe\nZutaten\n400 g\nLinsen\n1\nZwiebel\nSalz\nZubereitung\nAlles kochen.');
    expect(parseRecipe('Salat\nZutaten: für 4 Personen\n1 Gurke\nZubereitung (20 Min.)\nSchneiden')).toMatchObject({ servings: 4, instructions: 'Schneiden' });
    expect(r.ingredients.map((i) => [i.name, i.quantity])).toEqual([['Linsen', 400], ['Zwiebel', 1], ['Salz', null]]);
  });

  it('nummerierte Schritte ohne Überschrift, Unbekanntes geht nicht verloren', () => {
    const r = parseRecipe('Rührei\nSchnell gemacht und lecker.\n4 Eier\n1 EL Butter\n1. Eier verquirlen\n2. In Butter stocken lassen');
    expect(r.ingredients).toHaveLength(2);
    expect(stepsOf(r.instructions)).toEqual(['Schnell gemacht und lecker.', 'Eier verquirlen', 'In Butter stocken lassen']);
  });

  it('leerer oder beliebiger Text stürzt nicht ab', () => {
    expect(parseRecipe('').title).toBe('');
    expect(parseRecipe('???').ingredients).toEqual([]);
    expect(parseRecipe(`${'x'.repeat(5000)}\n`.repeat(20)).title.length).toBeLessThanOrEqual(200);
  });
});

describe('Ähnliche Namen', () => {
  const item = (name: string, extra = {}) => ({ id: name, name, name_key: nameKey(name), deleted_at: null, use_count: 0, ...extra }) as ItemRow;
  const items = ['Zwiebeln', 'Eier', 'Spaghetti', 'Reis', 'Äpfel', 'Öl', 'Milch'].map((n) => item(n));
  it.each([['Zwiebel', 'Zwiebeln'], ['Ei', 'Eier'], ['Spagetti', 'Spaghetti'], ['Apfel', 'Äpfel']])('„%s“ fragt nach „%s“', (name, known) => {
    expect(matchName(name, items)).toMatchObject({ kind: 'similar', item: { name: known } });
  });
  it('gleich geschrieben passt, anderes ist neu, Vergessenes zählt nicht', () => {
    expect(matchName('zwiebeln ', items).kind).toBe('known');
    expect(matchName('Hafermilch', items).kind).toBe('new');
    expect(matchName('Eis', items).kind).toBe('new');
    expect(matchName('Zimt', [item('Zimt', { deleted_at: 'x' })]).kind).toBe('new');
  });
});

it('sehr lange Zeilen gehen schnell', () => {
  const start = performance.now();
  expect(parseRecipe('7'.repeat(40_000)).servings).toBeNull();
  parseRecipe(`Kuchen\nZeit ${'7'.repeat(40_000)}`);
  expect(parseIngredients('a'.repeat(40_000))).toHaveLength(1);
  expect(performance.now() - start).toBeLessThan(1000);
  expect(parseRecipe('Kuchen\n4 - 6 Portionen').servings).toBe(4);
  expect(parseRecipe('Kuchen\nfür 50-1000 Personen').servings).toBe(50);
});

it('Link und Stichwörter', () => {
  expect(cleanUrl('example.com/kuchen')).toBe('https://example.com/kuchen');
  expect(cleanUrl('http://example.com')).toBe('http://example.com');
  expect(cleanUrl('javascript:alert(1)')).toBeNull();
  expect(cleanUrl('kein link')).toBeNull();
  expect(cleanUrl('https://name:wort@example.com/kuchen')).toBeNull();
  expect(cleanTags(['#Schnell', 'schnell', ' Suppe '])).toEqual(['Schnell', 'Suppe']);
});
