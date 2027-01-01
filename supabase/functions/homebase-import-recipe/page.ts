// Webseite sicher holen und das Rezept darin finden. Ohne Deno-Eigenheiten, damit die Tests der App es prüfen können
// (src/modules/recipes/data/importPage.test.ts).

/** invalid_link = so kann es kein Link sein · unreachable = nicht erreichbar ODER intern (bewusst nicht unterschieden)
 *  blocked = die Seite sperrt Abrufe · no_recipe = keine Rezeptdaten auf der Seite */
export type ImportError = 'invalid_link' | 'unreachable' | 'blocked' | 'no_recipe';
export class ImportProblem extends Error {
  constructor(readonly code: ImportError) {
    super(code);
  }
}

export type ImportedRecipe = { title: string; servings: number | null; minutes: number | null; ingredients: string[]; steps: string[] };

export type Net = {
  /** alle A- und AAAA-Adressen des Namens; wirft, wenn es sie nicht sicher sagen kann */
  resolve: (host: string, signal: AbortSignal) => Promise<string[]>;
  fetch: typeof fetch;
};

const LINK_MAX = 1000;
const REDIRECTS_MAX = 3;
const TIME_MAX = 10_000;
const BYTES_MAX = 3 * 1024 * 1024;

const TITLE_MAX = 200;
const INGREDIENTS_MAX = 100;
const INGREDIENT_MAX = 300;
const STEPS_MAX = 200;
const STEPS_TOTAL_MAX = 20_000;
const NODES_MAX = 20_000;

// --- Adressen -------------------------------------------------------------------------------------------------------

/** Nur http/https auf dem üblichen Port, ohne Zugangsdaten */
export function readLink(value: unknown, base?: URL): URL {
  if (typeof value !== 'string' || !value || value.length > LINK_MAX * (base ? 2 : 1)) throw new ImportProblem(base ? 'unreachable' : 'invalid_link');
  let url: URL;
  try {
    url = new URL(value, base);
  } catch {
    throw new ImportProblem(base ? 'unreachable' : 'invalid_link');
  }
  if (!/^https?:$/.test(url.protocol) || url.port || url.username || url.password || !url.hostname) {
    throw new ImportProblem(base ? 'unreachable' : 'invalid_link');
  }
  return url;
}

const INTERNAL_NAME = /(?:^|\.)(?:localhost|local|localdomain|internal|intranet|lan|home|corp|private|arpa|test|invalid|onion)$/;

/** Ein öffentlicher Name mit Punkt. IP-Adressen nie, auch nicht als Zahl: „http://2130706433“ macht URL() zu 127.0.0.1 */
export function isPublicName(hostname: string): boolean {
  const name = hostname.toLowerCase().replace(/\.+$/, '');
  return name.includes('.') && !/[:[\]]/.test(name) && !/(?:^|\.)\d+$/.test(name) && !INTERNAL_NAME.test(name);
}

/** Nur öffentliche Adressen. Alles, was hier nicht sicher erkannt wird, gilt als intern. */
export function isPublicAddress(address: string): boolean {
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(address);
  if (v4) {
    const [a, b, c, d] = v4.slice(1).map(Number) as [number, number, number, number];
    if ([a, b, c, d].some((n) => n > 255)) return false;
    return !(
      a === 0 || a === 10 || a === 127 || a >= 224 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 192 && b === 0 && (c === 0 || c === 2)) ||
      (a === 192 && b === 88 && c === 99) ||
      (a === 198 && (b === 18 || b === 19)) ||
      (a === 198 && b === 51 && c === 100) ||
      (a === 203 && b === 0 && c === 113)
    );
  }
  // IPv6: nur 2000::/3. IPv4 in IPv6 (::ffff:…, 64:ff9b::…), ::1, fc00::/7 und fe80::/10 liegen alle außerhalb
  if (!/^[0-9a-f:.]+$/i.test(address) || !address.includes(':')) return false;
  const [first = 0, second = 0] = address.split(':').map((part) => parseInt(part || '0', 16));
  if (first < 0x2000 || first > 0x3fff) return false;
  return !(
    (first === 0x2001 && (second < 0x200 || second === 0xdb8)) || // Teredo und Sonderbereiche, Beispieladressen
    first === 0x2002 || // 6to4: enthält eine IPv4-Adresse
    (first === 0x3fff && second < 0x1000)
  );
}

// --- Abruf ----------------------------------------------------------------------------------------------------------

/** Höchstens 3 Weiterleitungen, jede wird wie der erste Link geprüft. 10 Sekunden für alles zusammen. */
export async function loadPage(link: URL, net: Net): Promise<string> {
  const signal = AbortSignal.timeout(TIME_MAX);
  let url = link;
  try {
    for (let hop = 0; hop <= REDIRECTS_MAX; hop++) {
      if (!isPublicName(url.hostname)) throw new ImportProblem('unreachable');
      const addresses = await Promise.race([net.resolve(url.hostname, signal), aborted(signal)]);
      if (!addresses.length || !addresses.every(isPublicAddress)) throw new ImportProblem('unreachable');
      // shortcut: fetch löst den Namen noch einmal auf, zieht er genau dazwischen um, greift die Prüfung nicht. Zurück kämen
      // auch dann nur Rezeptfelder. Schließen, sobald sich bei Supabase an die geprüfte Adresse binden lässt.
      const answer = await net.fetch(url, {
        redirect: 'manual',
        signal,
        headers: { Accept: 'text/html,application/xhtml+xml', 'Accept-Language': 'de,en;q=0.5', 'User-Agent': 'Mozilla/5.0 (compatible; RecipeImport/1.0)' },
      });
      if ([301, 302, 303, 307, 308].includes(answer.status)) {
        await answer.body?.cancel();
        url = readLink(answer.headers.get('location'), url);
        continue;
      }
      const type = answer.headers.get('content-type') ?? '';
      const problem: ImportError | null = [401, 402, 403, 429, 451, 503].includes(answer.status)
        ? 'blocked'
        : !answer.ok
          ? 'unreachable'
          : /^\s*(?:text\/html|application\/xhtml\+xml)\b/i.test(type)
            ? null
            : 'no_recipe';
      if (problem || !answer.body) {
        await answer.body?.cancel();
        throw new ImportProblem(problem ?? 'no_recipe');
      }
      return decode(await readLimited(answer.body), type);
    }
    throw new ImportProblem('unreachable');
  } catch (error) {
    throw error instanceof ImportProblem ? error : new ImportProblem('unreachable');
  }
}

/** Wirft, sobald die Zeit um ist, auch wenn die Namensauflösung selbst nicht darauf achtet */
const aborted = (signal: AbortSignal): Promise<never> =>
  new Promise((_, reject) => signal.addEventListener('abort', () => reject(new ImportProblem('unreachable')), { once: true }));

/** Gezählt wird nach dem Entpacken: Eine winzige gepackte Seite darf nicht riesig werden */
async function readLimited(body: ReadableStream<Uint8Array>): Promise<Uint8Array> {
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > BYTES_MAX) {
      await reader.cancel();
      throw new ImportProblem('no_recipe');
    }
    chunks.push(value);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    all.set(chunk, at);
    at += chunk.byteLength;
  }
  return all;
}

function decode(bytes: Uint8Array, type: string): string {
  const label = /charset\s*=\s*["']?([\w-]+)/i.exec(type) ?? /<meta[^<>]{0,200}charset\s*=\s*["']?([\w-]+)/i.exec(new TextDecoder('latin1').decode(bytes.subarray(0, 4096)));
  try {
    return new TextDecoder(label?.[1] ?? 'utf-8').decode(bytes);
  } catch {
    return new TextDecoder().decode(bytes);
  }
}

// --- Rezept ---------------------------------------------------------------------------------------------------------

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : value === undefined || value === null ? [] : [value]);

/** Nur strukturierte Daten (JSON-LD, schema.org „Recipe“). Aus dem Seitentext wird nichts geraten. */
export function findRecipe(html: string): ImportedRecipe {
  let nodes = 0;
  let spare: ImportedRecipe | null = null;
  for (const data of jsonBlocks(html)) {
    // Der Reihe nach von außen nach innen: Das Rezept der Seite steht vor verlinkten anderen
    const queue: unknown[] = [data];
    for (let i = 0; i < queue.length && nodes < NODES_MAX; i++, nodes++) {
      const node = queue[i];
      if (Array.isArray(node)) queue.push(...node.slice(0, NODES_MAX));
      if (!isObject(node)) continue;
      if (list(node['@type']).some((type) => typeof type === 'string' && /(?:^|[/:])Recipe$/.test(type))) {
        const recipe = readRecipe(node);
        if (recipe.ingredients.length) return recipe;
        if (recipe.steps.length) spare ??= recipe;
        continue;
      }
      for (const value of Object.values(node)) if (typeof value === 'object' && value !== null) queue.push(value);
    }
  }
  if (spare) return spare;
  throw new ImportProblem('no_recipe');
}

function* jsonBlocks(html: string): Generator<unknown> {
  const open = /<script\b/gi;
  const close = /<\/script/gi;
  for (let match = open.exec(html); match; match = open.exec(html)) {
    const start = html.indexOf('>', match.index);
    if (start < 0) return;
    close.lastIndex = start;
    const end = close.exec(html);
    if (!end) return;
    open.lastIndex = end.index + 1;
    if (!/type\s*=\s*["']?application\/ld(?:\+|&#x2b;|&#43;|&plus;)json/i.test(html.slice(match.index, Math.min(start, match.index + 1000)))) continue;
    // Manche Seiten packen das JSON in CDATA oder einen Kommentar oder hängen ein Semikolon an
    const text = html
      .slice(start + 1, end.index)
      .trimStart()
      .replace(/^(?:\/\/|\/\*)?\s*(?:<!\[CDATA\[|<!--)(?:\s*\*\/)?/, '')
      .trimEnd()
      .replace(/(?:\/\/|\/\*)?\s?(?:\]\]>|-->)(?:\*\/)?$/, '')
      .trimEnd()
      .replace(/;$/, '');
    try {
      yield JSON.parse(text);
    } catch {
      try {
        // Häufiger Fehler auf Webseiten: echte Zeilenumbrüche mitten in einem Text
        yield JSON.parse(text.replace(/[\u0000-\u001f]+/g, ' '));
      } catch {
        // kaputter Block, der nächste kann das Rezept enthalten
      }
    }
  }
}

function readRecipe(node: Json): ImportedRecipe {
  const listed = list(node.recipeIngredient);
  const ingredients = (listed.length ? listed : list(node.ingredients))
    .slice(0, INGREDIENTS_MAX)
    .flatMap((value) => (typeof value === 'string' ? lines(value.slice(0, 5000)) : []))
    .slice(0, INGREDIENTS_MAX)
    .map((line) => cut(line, INGREDIENT_MAX));
  const steps: string[] = [];
  readSteps(node.recipeInstructions, steps, 0);
  let left = STEPS_TOTAL_MAX;
  const kept = steps.slice(0, STEPS_MAX).flatMap((step) => {
    const text = cut(step, Math.max(0, left));
    left -= text.length + 1;
    return text ? [text] : [];
  });
  return {
    title: typeof node.name === 'string' ? cut(lines(node.name.slice(0, 1000)).join(' '), TITLE_MAX) : '',
    servings: readServings(node.recipeYield),
    minutes: readMinutes(node),
    ingredients,
    steps: kept,
  };
}

function readSteps(value: unknown, into: string[], depth: number): void {
  for (const item of list(value)) {
    if (into.length >= STEPS_MAX || depth > 4) return;
    if (typeof item === 'string') into.push(...lines(item.slice(0, STEPS_TOTAL_MAX * 2)));
    else if (Array.isArray(item)) readSteps(item, into, depth + 1);
    else if (isObject(item)) {
      // Abschnitt („Für den Teig“) mit eigenen Schritten: Sein Name wird eine eigene Zeile
      if (list(item.itemListElement).length) {
        if (typeof item.name === 'string') into.push(...lines(item.name.slice(0, 500)));
        readSteps(item.itemListElement, into, depth + 1);
      } else readSteps(typeof item.text === 'string' && item.text.trim() ? item.text : typeof item.name === 'string' ? item.name : item.item, into, depth + 1);
    }
  }
}

function readServings(value: unknown): number | null {
  for (const item of list(value).slice(0, 10)) {
    const plain = isObject(item) ? item.value : item;
    if (typeof plain !== 'string' && typeof plain !== 'number') continue;
    const n = Number(/\d{1,6}/.exec(String(plain).slice(0, 200))?.[0]);
    if (n >= 1 && n <= 100) return n;
  }
  return null;
}

/** „PT1H30M“; ohne Gesamtzeit zählt Vorbereitung plus Kochen */
function readMinutes(node: Json): number | null {
  const minutes = (value: unknown): number => {
    const m = typeof value === 'string' ? /^P(?:0+Y)?(?:0+M)?(?:(\d{1,4})D)?(?:T(?:(\d{1,5}(?:\.\d{1,4})?)H)?(?:(\d{1,6}(?:\.\d{1,4})?)M)?(?:(\d{1,8}(?:\.\d{1,9})?)S)?)?$/i.exec(value.trim().slice(0, 60)) : null;
    return m ? Math.round(Number(m[1] ?? 0) * 1440 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0) + Number(m[4] ?? 0) / 60) : 0;
  };
  const total = minutes(node.totalTime) || minutes(node.prepTime) + minutes(node.cookTime);
  return total >= 1 && total <= 10_000 ? total : null;
}

const ENTITIES: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', auml: 'ä', ouml: 'ö', uuml: 'ü', Auml: 'Ä', Ouml: 'Ö', Uuml: 'Ü', szlig: 'ß',
  frac12: '½', frac14: '¼', frac34: '¾', deg: '°', ndash: '–', mdash: '—', hellip: '…', eacute: 'é', egrave: 'è', agrave: 'à', ccedil: 'ç',
  rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', bdquo: '„', times: '×', shy: '', frasl: '/', icirc: 'î', ecirc: 'ê', acirc: 'â', ntilde: 'ñ', Eacute: 'É',
};

/** Reiner Text ohne HTML, je Zeile ein Eintrag, ohne Steuerzeichen */
function lines(value: string): string[] {
  return value
    .replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|([a-z]{2,8}\d{0,2}));/gi, (all, dec?: string, hex?: string, name?: string) => {
      if (name) return ENTITIES[name] ?? all;
      const code = dec ? Number(dec) : parseInt(hex!, 16);
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : ' ';
    })
    // Weiche Trennstriche und unsichtbare Zeichen verschwinden ganz: „Kartoffel­salat“ ist ein Wort. Halbe Zeichen lehnt Postgres ab
    .replace(/[\u00ad\u200b\u2060\ufeff]|\p{Surrogate}/gu, '')
    .replace(/<(?:br|\/p|\/li|\/div|\/h\d)\b[^<>]*>/gi, '\n')
    .replace(/<\/?[a-z!][^<>]*>/gi, '')
    .split(/[\n\r]+/)
    .map((line) => line.replace(/[\s\p{Cc}\u200e\u200f\u202a-\u202e\u2066-\u2069]+/gu, ' ').trim())
    .filter(Boolean);
}

/** Nach ganzen Zeichen kürzen, nie mitten in einem Emoji */
const cut = (text: string, max: number): string => (text.length <= max ? text : text.slice(0, max).replace(/[\ud800-\udbff]$/, '')).trim();
