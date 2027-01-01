import { isOnlyAmount, parseIngredients, startsWithAmount, type IngredientLine } from './parseIngredient';
import { INSTRUCTIONS_MAX, MINUTES_MAX, SECTION_MAX, SERVINGS_MAX, TITLE_MAX } from './tables';
import { cleanUrl } from './text';

/** Kopierten Rezepttext aufteilen. Läuft nur auf dem Gerät und rät im Zweifel zu den Schritten: Dort geht nichts verloren. */

export type ParsedRecipe = {
  title: string;
  servings: number | null;
  minutes: number | null;
  sourceUrl: string | null;
  ingredients: (IngredientLine & { section: string | null })[];
  instructions: string;
};

/** „Zutaten“, „Zutaten für 4 Personen“, „Zutaten für den Teig:“, aber nicht „Die Zutaten vermengen“ */
const INGREDIENTS_HEAD = /^(?:die\s+)?zutaten(?:liste)?(?:\s+für\s+(?:eine?n?|\d+)\s+[^.!?]{1,40}|\s+(?:für\s+)?(?:(?:ca\.?|circa|etwa|rund)\s+)?\d+(?:\s*(?:-|–|bis)\s*\d+)?(?:\s+\p{L}+\.?)?|\s+für\s+\p{L}+(?:\s+\p{L}+)?|\s[^:]*(?=:$))?(?:\s*\([^()]*\))?\s*:?$/iu;
/** alles in einer Zeile: „Zutaten: 200 g Mehl, 3 Eier“ */
const INGREDIENTS_INLINE = /^zutaten(?:liste)?(?:\s+für\s+[^:]{1,30})?\s*:\s*(?!für\s)(\S.*)$/iu;
/** „Für die Soße“ */
const SECTION_LINE = /^für\s+(?:den|die|das)\s+\p{L}+(?:\s+\p{L}+)?\s*:?$/iu;
const STEPS_HEAD = /^(?:und\s+)?(?:zubereitung|anleitung|arbeitsschritte|schritte|so geht(?:['’]?s| es)|so wird(?:['’]?s| es) gemacht)\b(?:[^.]{0,30}|\s*\([^()]{0,30}\)\s*:?)$/i;
const SERVINGS = /(?<!\d)(\d{1,3})\s*(?:-|–|bis)?\s*\d*\s*(?:portion(?:en)?|person(?:en)?|pers\.?|port\.?)(?![\p{L}])/iu;
const SERVINGS_LABEL = /^(?:portionen|personen)\s*:?\s*(\d{1,3})$/i;
const TIME = /(?:(\d+(?:[.,]\d+)?)\s*(?:h|std\.?|stunden?)(?![\p{L}]))?\s*(?:(\d+)\s*(?:min\.?|minuten?)(?![\p{L}]))?/iu;
const TIME_LINE = /^(?:\p{L}+zeit|gesamt|dauer|zeit|insgesamt)\b.*[\d½¼¾]/iu;
const URL = /https?:\/\/\S+/i;

const PARTS: Record<string, string> = { '½': ',5', '1/2': ',5', '¼': ',25', '1/4': ',25', '¾': ',75', '3/4': ',75' };

function minutesIn(source: string): number | null {
  const line = source.replace(/(?:(?<!\d)(\d+)\s*|(?<!\d))([½¼¾]|(?<!\d)(?:1\/2|1\/4|3\/4)(?!\d))/g, (_, whole: string | undefined, part: string) => `${whole ?? 0}${PARTS[part]}`);
  for (let at = 0; at < line.length; at++) {
    if (!/\d/.test(line[at]!) || /[\d.,]/.test(line[at - 1] ?? '')) continue;
    const match = TIME.exec(line.slice(at));
    if (match?.index !== 0 || (!match[1] && !match[2])) continue;
    const total = Math.round(Number((match[1] ?? '0').replace(',', '.')) * 60) + Number(match[2] ?? 0);
    if (total >= 1 && total <= MINUTES_MAX) return total;
  }
  return null;
}

const withoutStepNumber = (line: string) => line.replace(/^(?:(?:schritt\s*)?\d{1,2}\s*[.):]\s*|schritt\s*\d{1,2}\s*$|[-–•*]\s+)/i, '').trim();
const looksLikeSentence = (line: string) => /[.!?]$/.test(line) || line.length > 80;
const servingsOf = (value: string | undefined): number | null => {
  const n = Number(value);
  return n >= 1 && n <= SERVINGS_MAX ? n : null;
};

export function parseRecipe(source: string): ParsedRecipe {
  const lines = source.replace(/\r\n?/g, '\n').split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const result: ParsedRecipe = { title: '', servings: null, minutes: null, sourceUrl: null, ingredients: [], instructions: '' };
  const steps: string[] = [];
  const stepsAt = lines.findIndex((l) => STEPS_HEAD.test(l));
  const hasStepsHead = stepsAt >= 0;
  const hasIngredientsHead = lines.slice(0, hasStepsHead ? stepsAt : undefined).some((l) => INGREDIENTS_HEAD.test(l) || INGREDIENTS_INLINE.test(l));
  let part: 'top' | 'ingredients' | 'steps' = 'top';
  let section: string | null = null;
  let total = false;

  /** Portionen und Zeit herauslesen; true = die Zeile besteht nur daraus */
  const readFacts = (line: string): boolean => {
    let servings = SERVINGS_LABEL.exec(line) ?? SERVINGS.exec(line);
    // „2 Portionen Reis“ in der Zutatenliste ist eine Zutat
    if (servings && part === 'ingredients' && startsWithAmount(line) && /^\s*\p{L}/u.test(line.slice(servings.index + servings[0].length))) servings = null;
    if (servings) result.servings ??= servingsOf(servings[1]);
    const isTime = TIME_LINE.test(line) || (line.length < 25 && minutesIn(line) !== null && !looksLikeSentence(line) && /^\D{0,3}\d+\s*(?:h|std|stunde|min)/i.test(line));
    if (isTime) {
      const minutes = minutesIn(line);
      // Die Gesamtzeit zählt mehr als die Arbeitszeit
      const isTotal = /^(?:gesamt|insgesamt|dauer)/i.test(line);
      if (minutes && (result.minutes === null || (isTotal && !total))) {
        result.minutes = minutes;
        total = isTotal;
      }
    }
    return isTime || Boolean(servings && line.length < 45 && !startsWithSentence(line));
  };
  const addIngredient = (line: string) => result.ingredients.push(...parseIngredients(line).map((i) => ({ ...i, section })));

  for (let i = 0; i < lines.length; i++) {
    let line = lines[i]!;
    const url = URL.exec(line);
    if (url) {
      result.sourceUrl ??= cleanUrl(url[0].replace(/[).,;]+$/, ''));
      line = line.replace(url[0], '').replace(/^(?:quelle|link|von)\s*:?\s*$/i, '').trim();
      if (!line) continue;
    }
    // Mitten in der Zubereitung nur, wenn es dort wirklich als Überschrift steht
    const isHead = part === 'steps' && result.ingredients.length ? /^zutaten(?:liste)?(?:\s[^:]*(?=:))?:?$/i.test(line) : INGREDIENTS_HEAD.test(line);
    if (isHead && line.length < 60) {
      part = 'ingredients';
      const whatFor = /für\s+(?:den|die|das)\s+[^:(]+/iu.exec(line)?.[0].trim();
      section = whatFor ? `F${whatFor.slice(1)}` : null;
      readFacts(line);
      continue;
    }
    const inline = part === 'steps' ? null : INGREDIENTS_INLINE.exec(line);
    if (inline) {
      part = 'ingredients';
      section = null;
      readFacts(line.slice(0, line.indexOf(':')));
      // Klein geschrieben gehört es noch zur Zutat davor: „1 Zwiebel, fein gehackt“
      const pieces = inline[1]!.replace(/\.$/, '').split(/[,;]\s+/).reduce<string[]>((all, piece) => {
        if (all.length && /^\p{Ll}/u.test(piece)) all[all.length - 1] += `, ${piece}`;
        else if (piece.trim()) all.push(piece);
        return all;
      }, []);
      pieces.forEach(addIngredient);
      continue;
    }
    if (STEPS_HEAD.test(line)) {
      part = 'steps';
      readFacts(line);
      continue;
    }
    if (part !== 'steps' && (result.title || /^\d{1,3} ?(?:portionen|personen)$/i.test(line)) && readFacts(line)) continue;

    if (!result.title && part === 'top' && !startsWithAmount(line)) {
      readFacts(line);
      const title = line.replace(/\s*[([][^()[\]]*[)\]]\s*$/, (inner) => (SERVINGS.test(inner) ? '' : inner)).replace(/\s+für\s+\d+\s+(?:portionen|personen)$/i, '');
      result.title = [...title].slice(0, TITLE_MAX).join('').trim();
      continue;
    }
    const opensSection = SECTION_LINE.test(line) && startsWithAmount(lines[i + 1] ?? '');
    if (part === 'top' && !hasIngredientsHead && (opensSection || startsWithAmount(line)) && !looksLikeSentence(line)) part = 'ingredients';

    if (part === 'ingredients') {
      const next = lines[i + 1];
      if (isOnlyAmount(line) && next && !startsWithAmount(next)) {
        addIngredient(`${line} ${next}`);
        i++;
        continue;
      }
      if ((/:$/.test(line) || SECTION_LINE.test(line)) && !startsWithAmount(line) && line.length <= SECTION_MAX) {
        section = line.replace(/\s*:$/, '') || null;
        continue;
      }
      // Ohne Überschrift „Zubereitung“ beginnt sie mit dem ersten ganzen Satz oder der ersten nummerierten Zeile
      const stepsBegin = !hasStepsHead && (looksLikeSentence(line) || /^(?:schritt\s*)?\d{1,2}[.)]\s/i.test(line)) && !(startsWithAmount(line) && line.length < 40);
      if (!stepsBegin) {
        addIngredient(line);
        continue;
      }
      part = 'steps';
    }
    const step = withoutStepNumber(line);
    if (step) steps.push(step);
  }
  result.instructions = [...steps.join('\n')].slice(0, INSTRUCTIONS_MAX).join('');
  return result;
}

function startsWithSentence(line: string): boolean {
  return /[.!?]$/.test(line) && !/\b(?:pers|port|min|std)\.$/i.test(line);
}
