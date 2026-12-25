import { describe, expect, it } from 'vitest';
import { excerpt, findHits, fold, indexEntries, markWords, searchWords, snippetOf } from './match';
import type { SearchEntry } from './types';

const entry = (id: string, title: string, rest: Partial<SearchEntry> = {}): SearchEntry => ({ id, title, to: `/${id}`, ...rest });
const ids = (entries: SearchEntry[], query: string) => findHits(indexEntries(entries), searchWords(query)).map((h) => h.id);
const marked = (text: string, query: string) => markWords(text, searchWords(query)).filter((p) => p.hit).map((p) => p.text);

describe('Wörter', () => {
  it('Groß- und Kleinschreibung, Umlautpunkte, Akzente und ß sind egal', () => {
    expect(fold('Äpfel CAFÉ Straße')).toBe('apfel cafe strasse');
    expect(searchWords('  Milch  #Urlaub milch ')).toEqual(['milch', 'urlaub']);
    expect(searchWords(' # ')).toEqual([]);
  });
});

describe('Markieren', () => {
  it('trifft auch bei Umlauten, ß und Emojis genau die richtigen Zeichen', () => {
    expect(marked('🍎 Äpfel vom Markt', 'apfel')).toEqual(['Äpfel']);
    expect(marked('Hauptstraße 5', 'strasse')).toEqual(['straße']);
    expect(marked('A\u0308pfel', 'äpfel')).toEqual(['Äpfel']);
    expect(marked('Milch und Buttermilch', 'milch')).toEqual(['Milch', 'milch']);
  });
  it('verliert keinen Text', () => {
    const text = 'Größe: 5 × Äpfel, süß 🍎';
    expect(markWords(text, ['s', 'apf']).map((p) => p.text).join('')).toBe(text);
    expect(markWords('', ['a'])).toEqual([]);
  });
});

describe('Ausschnitt', () => {
  it('zeigt die Umgebung des Worts in einer Zeile', () => {
    const text = `${'Vorne steht viel anderes. '.repeat(10)}\nHier ist der Schlüssel versteckt. ${'Danach auch. '.repeat(20)}`;
    const part = excerpt(text, ['schlussel']);
    expect(part).toContain('Schlüssel versteckt');
    expect(part.startsWith('… ')).toBe(true);
    expect(part.endsWith(' …')).toBe(true);
    expect(part.length).toBeLessThan(120);
  });
  it('findet die Stelle auch nach vielen ß, Emojis und in langen Wörtern', () => {
    expect(excerpt(`${'Straße 🍎 '.repeat(200)}Schlüssel`, ['schlussel'])).toContain('Schlüssel');
    expect(excerpt(`${'x'.repeat(500)}ziel${'y'.repeat(500)}`, ['ziel'])).toContain('ziel');
  });
  it('lässt Kurzes ganz', () => expect(excerpt('Nur kurz', ['kurz'])).toBe('Nur kurz'));
});

describe('Treffer', () => {
  it('verlangt jedes Wort, egal wo und in welcher Reihenfolge', () => {
    const list = [entry('a', 'Milch', { fields: [{ text: 'Bio vom Hof' }] }), entry('b', 'Milch')];
    expect(ids(list, 'hof milch')).toEqual(['a']);
    expect(ids(list, 'milch')).toEqual(['a', 'b']);
    expect(ids(list, '  ')).toEqual([]);
  });
  it('Titel zuerst, Vergangenes zuletzt', () => {
    const list = [
      entry('alt', 'Zahnarzt', { late: true }),
      entry('text', 'Termine', { fields: [{ text: 'Zahnarzt anrufen' }] }),
      entry('titel', 'Zahnarzt'),
    ];
    expect(ids(list, 'zahnarzt')).toEqual(['titel', 'text', 'alt']);
  });
  it('genau so Benanntes ganz vorn', () => {
    expect(ids([entry('a', 'Buttermilch'), entry('b', 'Milch')], 'milch')).toEqual(['b', 'a']);
  });
  it('zeigt, wo das Wort steht, aber nicht, was schon dasteht', () => {
    const rice = entry('a', 'Reis', { fields: [{ text: 'Keller', shown: true }, { label: 'Notiz', text: 'für Risotto' }] });
    expect(snippetOf(rice, ['risotto'])).toEqual({ label: 'Notiz', text: 'für Risotto' });
    expect(snippetOf(rice, ['keller'])).toBeNull();
  });
  it('verrät den Text eines verdeckten Felds nicht', () => {
    const secret = entry('a', 'Miete', { fields: [{ label: 'Notiz', text: 'früher 480 Euro', secret: () => true }] });
    expect(snippetOf(secret, ['fruher'])).toEqual({ label: 'Notiz', text: null });
  });
});
