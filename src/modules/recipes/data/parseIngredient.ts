import { cleanName, ITEM_NAME_MAX } from '@/shared/catalog/names';
import { unitFromText } from '@/shared/catalog/units';
import { INGREDIENT_NOTE_MAX } from './tables';

/**
 * Eine Zutatenzeile lesen („200 g Mehl“, „1 gestr. EL Öl“, „2–3 große Zwiebeln, fein gewürfelt“). Eigene Erkennung: Die
 * Schnelleingabe des Einkaufs kennt keine Küchenmaße und bleibt, wie sie ist. Was zwei Deutungen hat, wird gefragt.
 */

export type ParsedIngredient = { name: string; quantity: number | null; unit: string | null; note: string | null };
/** Zwei Deutungen: Der Text zeigt beide zur Wahl */
export type AmountQuestion = { kind: 'range' | 'gr'; text: string; options: { quantity: number; unit: string | null; note: string | null }[] };
export type IngredientLine = ParsedIngredient & { question: AmountQuestion | null };

const FRACTIONS: Record<string, number> = { '½': 1 / 2, '⅓': 1 / 3, '⅔': 2 / 3, '¼': 1 / 4, '¾': 3 / 4, '⅛': 1 / 8, '⅜': 3 / 8, '⅝': 5 / 8, '⅞': 7 / 8, '⅕': 1 / 5 };
const FRACTION = Object.keys(FRACTIONS).join('');
/** 1 1/2 · 3/4 · 1½ · ½ · 1.000 · 1,5 · 2 */
const NUMBER = String.raw`(?:\d+\s+\d+\s*[/⁄]\s*\d+|\d+\s*[/⁄]\s*\d+|\d*\s?[${FRACTION}]|\d+(?:[.,]\d+)?)`;
const WORDS: Record<string, number> = { ein: 1, eine: 1, einen: 1, einer: 1, halbe: 0.5, halber: 0.5, halbes: 0.5, zwei: 2, drei: 3, vier: 4, fünf: 5, sechs: 6 };

/** Ein Punkt mit drei Ziffern trennt Tausender („1.500 g“), außer bei kg und l („1.500 kg“ sind 1,5) */
function toNumber(text: string, large = false): number | null {
  const s = text.trim().replace('⁄', '/');
  let value: number;
  const mixed = /^(?:(\d+)\s+)?(\d+)\s*\/\s*(\d+)$/.exec(s);
  const last = s.slice(-1);
  if (mixed) value = Number(mixed[1] ?? 0) + Number(mixed[2]) / Number(mixed[3]);
  else if (last in FRACTIONS) value = Number(s.slice(0, -1).trim() || 0) + FRACTIONS[last]!;
  else if (/^\d{1,3}\.\d{3}$/.test(s) && !large) value = Number(s.replace('.', ''));
  else value = Number(s.replace(',', '.'));
  return Number.isFinite(value) && value > 0 && value <= 100000 ? Math.round(value * 1000) / 1000 || null : null;
}

type UnitMatch = { unit: string | null; factor: number; large?: boolean };
const own = (unit: string, ...names: string[]): [string, UnitMatch][] => [unit.toLowerCase(), ...names].map((name) => [name, { unit, factor: 1 }]);
/** Zusätzlich zu den Einheiten des Einkaufs. Umlaute und ß wie geschrieben, ohne Punkt am Ende. */
const UNITS = new Map<string, UnitMatch>([
  ...own('EL', 'esslöffel', 'eßlöffel', 'essl', 'eßl', 'esslöffeln'),
  ...own('TL', 'teelöffel', 'teel', 'teelöffeln', 'kaffeelöffel'),
  ...own('Prise', 'prisen', 'pr'),
  ...own('Messerspitze', 'messerspitzen', 'msp', 'messersp'),
  ...own('Zehe', 'zehen', 'knoblauchzehe', 'knoblauchzehen'),
  ...own('Tasse', 'tassen'),
  ...own('Schuss', 'schuß', 'spritzer', 'schüsse'),
  ...own('Handvoll', 'handvoll', 'hand'),
  ...own('Scheibe', 'scheiben', 'scheib'),
  ...own('Stange', 'stangen'),
  ...own('Zweig', 'zweige', 'zweigen'),
  ...own('Blatt', 'blätter'),
  ...own('Würfel'),
  ...own('Knolle', 'knollen'),
  ...own('Packung', 'pckg', 'pkt', 'paket', 'pakete', 'p', 'tüte', 'tüten'),
  ...own('Portion', 'portionen'),
  ['cl', { unit: 'ml', factor: 10 }],
  ['dl', { unit: 'ml', factor: 100 }],
  ['pfund', { unit: 'g', factor: 500 }],
  ['pfd', { unit: 'g', factor: 500 }],
  ['milliliter', { unit: 'ml', factor: 1 }],
  ['kilogramm', { unit: 'kg', factor: 1, large: true }],
]);

function findUnit(word: string): UnitMatch | null {
  const key = word.toLocaleLowerCase('de-DE').replace(/\.$/, '');
  const mine = UNITS.get(key);
  if (mine) return mine;
  const known = unitFromText(word);
  if (!known) return null;
  return { unit: known === 'Stück' ? null : known, factor: 1, large: known === 'kg' || known === 'l' };
}

/** Eigenschaften vor Einheit oder Name gehören in die Notiz: „2 große Zwiebeln“ sind Zwiebeln */
const TRAITS: [RegExp, string][] = [
  [/^(?:gestr\.|gestrichene[rnsm]?|gestrichen)$/i, 'gestrichen'],
  [/^(?:geh\.|gehäufte[rnsm]?|gehäuft)$/i, 'gehäuft'],
  [/^knapp(?:e[rnsm]?)?$/i, 'knapp'],
  [/^(?:große[rnsm]?|gross?e[rnsm]?|gr\.)$/i, 'groß'],
  [/^(?:kleine[rnsm]?|kl\.)$/i, 'klein'],
  [/^(?:mittelgroße[rnsm]?|mittlere[rnsm]?|mittelgr\.|m\.-?gr\.|m\.-?gro(?:ß|ss)e[rnsm]?)$/i, 'mittelgroß'],
  [/^(?:frische[rnsm]?)$/i, 'frisch'],
  [/^(?:reife[rnsm]?)$/i, 'reif'],
];

function takeTraits(text: string): { rest: string; traits: string[] } {
  let rest = text;
  const traits: string[] = [];
  for (;;) {
    const [, word, after] = /^(\S+)\s+(\S.*)$/u.exec(rest) ?? [];
    const trait = word && TRAITS.find(([pattern]) => pattern.test(word));
    if (!trait || !after) return { rest, traits };
    traits.push(trait[1]);
    rest = after;
  }
}

const UNIT_COMMA = new RegExp(String.raw`^(${NUMBER}\s*)(\p{L}+\.?),\s*(?:leicht\s+)?(?=(?:gestr|gestrichen|geh|gehäuft|knapp)[\p{L}]*\.?\s+\p{L})`, 'iu');

/** Aufzählungszeichen, „ca.“, „Zwiebel(n)“, „Dose/n“ */
function tidy(line: string): string {
  return cleanName(line.replace(/\t/g, ' '))
    .replace(/^(?:[-–—•*·▢☐□◦‣✓]\s*)+/u, '')
    .replace(/^(?:ca\.?|circa|etwa|ungefähr|rund)\s+(?=[\d½¼¾⅓⅔⅛])/iu, '')
    .replace(/(\p{L})\(((?:e|n|en|er|s|se|nen)?)\)/giu, '$1$2')
    .replace(/(\p{L}{2,})\/(n|en|e|er|r|s)(?=\s|,|$)/gu, '$1$2')
    // „1 TL, gestr. Salz“: Das Komma trennt hier keine Notiz ab
    .replace(UNIT_COMMA, (all: string, amount: string, word: string) => (findUnit(word) ? `${amount}${word} ` : all))
    // „1 000 g“
    .replace(/^(\d{1,3}) 000(?=\s*(?:g|gr|ml)\b)/i, '$1000')
    .trim();
}

/** Klammern und alles hinter dem ersten Komma sind Notiz; das Komma in „3,5 %“ nicht */
function takeNote(text: string): { rest: string; notes: string[] } {
  const notes: string[] = [];
  let rest = text.replace(/\s*\(([^()]*)\)/g, (_, inner: string) => {
    if (inner.trim()) notes.push(inner.trim());
    return '';
  });
  const comma = /,(?!\d)/.exec(rest);
  if (comma) {
    const after = rest.slice(comma.index + 1).trim();
    if (after) notes.unshift(after);
    rest = rest.slice(0, comma.index);
  }
  // „Puddingpulver à 37 g“
  const each = /\s+(?:à|á|zu je|je)\s+\d[\d.,]*\s*\p{L}+\.?$/iu.exec(rest);
  if (each) {
    notes.push(each[0].trim());
    rest = rest.slice(0, each.index);
  }
  const vague = /\s+(?:(?:nach|n\.?)\s*(?:belieben|geschmack|bedarf|b\.?)|zum\s+\S.*|zur\s+\S.*|für\s+(?:die|den|das)\s+\S.*)$/iu.exec(rest);
  if (vague && vague.index > 0) {
    notes.push(vague[0].trim());
    rest = rest.slice(0, vague.index);
  }
  return { rest: cleanName(rest), notes };
}

const joinNotes = (parts: readonly string[]): string | null => {
  const text = [...new Set(parts.map((p) => p.trim()).filter(Boolean))].join(', ');
  return text ? [...text].slice(0, INGREDIENT_NOTE_MAX).join('') : null;
};

/** „2 x 400 g“ */
const TIMES = new RegExp(String.raw`^(\d{1,2})\s*[x×]\s*(?=${NUMBER}(?:\s*(?:-|–|bis)\s*${NUMBER})?\s*\p{L})(.+)$`, 'iu');
/** „1 500 g Mehl“: 1500 g oder 1 × 500 g? */
const SPACED = /^(\d{1,2}) (\d{3})\s*(g|gr\.?|ml)\s+(\S.*)$/i;
/** hinter der Einheit: „à 400 g Tomaten“ */
const EACH = new RegExp(String.raw`^((?:à|á|a|je|zu je)\s+${NUMBER}\s*\p{L}+\.?)\s+(\S.*)$`, 'iu');
/** „nach Belieben Salz“ und „evtl. 1 EL Honig“ */
const BEFORE = /^(n\.\s*b\.|nach (?:belieben|geschmack|bedarf)|evtl\.|eventuell|optional:?)\s+(?=\S)(.+)$/iu;
/** Die Zahl gehört zum Namen: „Mehl Type 405“, „Weizenmehl 550“ */
const NUMBERED = /(?:\b(?:type|typ|nr\.?)|mehl)$/i;

const LEADING = new RegExp(String.raw`^(${NUMBER})(?:\s*(?:-|–|—|bis)\s*(${NUMBER}))?\s*(?:x\s+)?(.*)$`, 'iu');
const TRAILING = new RegExp(String.raw`^(\D.*?)[:\s]\s*(${NUMBER})\s*([\p{L}]+\.?)?$`, 'iu');

function withNote(line: IngredientLine, ...notes: string[]): IngredientLine {
  const add = (note: string | null) => joinNotes([...(note ? [note] : []), ...notes]);
  return { ...line, note: add(line.note), question: line.question && { ...line.question, options: line.question.options.map((o) => ({ ...o, note: add(o.note) })) } };
}

/** null = keine Zutat (leer) */
export function parseIngredient(line: string): IngredientLine | null {
  const text = tidy(line);
  if (!text) return null;
  const finish = (rawName: string, amount: { quantity: number | null; unit: string | null }, notes: string[], question: AmountQuestion | null = null) => {
    const { rest, traits } = takeTraits(rawName);
    const name = [...cleanName(rest.replace(/^(?:von\s+(?:der|dem|den)?\s*)/iu, '').replace(/[.;:]+$/, ''))].slice(0, ITEM_NAME_MAX).join('');
    if (!name) return null;
    const own = [...traits, ...notes];
    return {
      name,
      ...amount,
      note: joinNotes(own),
      question: question && { ...question, options: question.options.map((o) => ({ ...o, note: joinNotes([...(o.note ? [o.note] : []), ...own]) })) },
    };
  };

  const before = BEFORE.exec(text);
  if (before) {
    const word = before[1]!.toLowerCase();
    const again = parseIngredient(before[2]!);
    return again && withNote(again, /^n\./.test(word) ? 'nach Belieben' : /^(?:evtl|eventuell|optional)/.test(word) ? 'eventuell' : before[1]!);
  }
  const times = TIMES.exec(text);
  if (times) {
    const each = parseIngredient(times[2]!);
    const n = Number(times[1]);
    const multiply = (q: number) => Math.round(q * n * 1000) / 1000;
    if (each?.quantity && n > 0) {
      return {
        ...each,
        quantity: multiply(each.quantity),
        question: each.question && { ...each.question, text, options: each.question.options.map((o) => ({ ...o, quantity: multiply(o.quantity) })) },
      };
    }
  }
  const spaced = SPACED.exec(text);
  if (spaced) {
    const unit = /^ml$/i.test(spaced[3]!) ? 'ml' : 'g';
    const { rest, notes } = takeNote(spaced[4]!);
    const [many, few] = [Number(spaced[1]! + spaced[2]!), Number(spaced[1]) * Number(spaced[2])];
    const options = [many, few].map((quantity) => ({ quantity, unit, note: null }));
    if (few > 0) return finish(rest, { quantity: many, unit }, notes, { kind: 'range', text, options });
  }

  const lead = LEADING.exec(text);
  if (lead) {
    const { rest, notes } = takeNote(lead[3]!);
    const { rest: afterTraits, traits } = takeTraits(rest);
    const [, word = '', tail = ''] = /^(\S+)\s*(.*)$/u.exec(afterTraits) ?? [];
    // „2 gr. Zwiebeln“: zwei große oder zwei Gramm? Ab 50 kann es nur Gramm sein
    // „1 gr. Dose Tomaten“ ist dagegen eindeutig
    const big = /^gr\.\s/i.test(rest) && Boolean(tail) && findUnit(word) !== null;
    const [, grWord, grTail] = (big ? null : /^(gr\.?)\s+(.+)$/iu.exec(rest)) ?? [];
    const first = toNumber(lead[1]!);
    if (grWord && grTail && first && first < 50 && !lead[2]) {
      const amounts = [
        { quantity: first, unit: null, note: 'groß' },
        { quantity: first, unit: 'g', note: null },
      ];
      return finish(grTail, { quantity: first, unit: null }, notes, { kind: 'gr', text, options: amounts });
    }
    const found = word ? (grWord ? { unit: 'g', factor: 1 } : findUnit(word)) : null;
    const isClove = /^knoblauchzehen?$/i.test(word);
    // „1 Hand voll Kräuter“
    const [, each, eachTail] = (found ? EACH.exec(tail) : null) ?? [];
    const rawTail = eachTail ?? grTail ?? (found?.unit === 'Handvoll' ? tail.replace(/^voll\s+/i, '') : tail);
    const name = isClove ? `Knoblauch ${tail}`.trim() : found ? rawTail : rest;
    const useUnit = found !== null && (Boolean(rawTail) || isClove);
    const convert = (raw: string) => {
      const n = toNumber(raw, useUnit && 'large' in found && found.large);
      return n === null ? null : useUnit ? Math.round(n * found.factor * 1000) / 1000 : n;
    };
    const unit = useUnit ? found.unit : null;
    const quantity = convert(lead[1]!);
    const extra = [...(each ? [each] : []), ...(useUnit && !grTail ? traits : []), ...notes];
    if (quantity !== null) {
      const upper = lead[2] ? convert(lead[2]) : null;
      if (upper !== null && upper > quantity) {
        const options = [quantity, upper].map((q) => ({ quantity: q, unit, note: null }));
        return finish(useUnit ? name : rest, { quantity: upper, unit }, extra, { kind: 'range', text, options });
      }
      return finish(useUnit ? name : rest, { quantity, unit }, extra);
    }
  }

  const { rest, notes } = takeNote(text);
  // „eine Prise Salz“, „ein halber Bund Petersilie“, „zwei Eier“
  const spelled = /^(\p{L}+)\s+(?:(halbe[rsn]?)\s+)?(.+)$/iu.exec(rest);
  const number = spelled ? WORDS[spelled[1]!.toLowerCase()] : undefined;
  if (spelled && number) {
    const again = parseIngredient(`${spelled[2] ? 0.5 : number} ${spelled[3]}`.replace('.', ','));
    if (again) return withNote(again, ...notes);
  }
  const trail = TRAILING.exec(rest);
  if (trail) {
    const unit = trail[3] ? findUnit(trail[3]) : null;
    const n = toNumber(trail[2]!, unit?.large);
    if (n !== null && (trail[3] ? unit : !NUMBERED.test(trail[1]!))) {
      return finish(trail[1]!, { quantity: unit ? Math.round(n * unit.factor * 1000) / 1000 : n, unit: unit?.unit ?? null }, notes);
    }
  }
  // „etwas Salz“, „Prise Zimt“
  const vague = /^(?:etwas|ein wenig|wenig|ein bisschen|evtl\.|eventuell)\s+(.+)$/iu.exec(rest);
  const bare = vague?.[1] ?? rest;
  const [, word, tail] = /^(\S+)\s+(.+)$/u.exec(bare) ?? [];
  const unit = word && /^\p{Lu}/u.test(word) ? findUnit(word) : null;
  if (unit?.unit && tail && UNITS.has(word!.toLowerCase().replace(/\.$/, ''))) return finish(tail, { quantity: null, unit: unit.unit }, notes);
  return finish(bare, { quantity: null, unit: null }, notes);
}

const SEASONING = String.raw`(?:salz|pfeffer|zucker|muskat(?:nuss)?|paprika(?:pulver)?|curry(?:pulver)?|chili(?:flocken|pulver)?|kümmel|zimt|oregano|thymian|majoran|rosmarin|basilikum|petersilie|schnittlauch|öl|olivenöl|essig)(?![\p{L}])`;
const AND = String.raw`\s*(?:und\s|&|\+|,|/)\s*`;
const SEASONINGS = new RegExp(String.raw`^(?:etwas\s+)?(${SEASONING}(?:${AND}${SEASONING})+)(?=\s|,|$)(.*)$`, 'iu');

/** Wie parseIngredient, nur dass „Salz, Pfeffer und Muskat“ drei Zutaten ergibt */
export function parseIngredients(line: string): IngredientLine[] {
  const before = BEFORE.exec(tidy(line));
  if (before && SEASONINGS.test(before[2]!)) return parseIngredients(before[2]!).map((i) => withNote(i, /^n\./i.test(before[1]!) ? 'nach Belieben' : before[1]!));
  const several = SEASONINGS.exec(tidy(line));
  // „Salz, Pfeffer und Ölsardinen“: Das Letzte ist eine eigene Zutat, keine Notiz
  const last = several && /^\s*(?:(?:und|&)\s+(?=\S)|,\s*(?=\d))(.*)$/iu.exec(several[2]!)?.[1];
  const parts = several ? [...several[1]!.split(new RegExp(AND, 'iu')).map((name) => (last ? name : name + several[2]!)), ...(last ? [last] : [])] : [line];
  return parts.flatMap((part) => parseIngredient(part) ?? []);
}

const AMOUNT_START = new RegExp(String.raw`^(?:ca\.?\s+)?${NUMBER}`, 'iu');
const ONLY_AMOUNT = new RegExp(String.raw`^(?:ca\.?\s+)?${NUMBER}(?:\s*(?:-|–|bis)\s*${NUMBER})?\s*(?:(?:gestr\.|geh\.)\s*)?(\p{L}+\.?)?$`, 'iu');

/** Beginnt mit einer Menge („1. Mehl sieben“ ist dagegen ein Schritt) */
export const startsWithAmount = (line: string): boolean => {
  const text = tidy(line);
  return AMOUNT_START.test(text) && !/^\d+[.)]\s/.test(text);
};

/** Nur Menge und Einheit: Manche Seiten setzen den Namen in die nächste Zeile */
export const isOnlyAmount = (line: string): boolean => {
  const match = ONLY_AMOUNT.exec(tidy(line));
  return Boolean(match && (!match[1] || findUnit(match[1])));
};
