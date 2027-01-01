import { describe, expect, it, vi } from 'vitest';
import { findRecipe, isPublicAddress, isPublicName, loadPage, readLink, type Net } from '../../../../supabase/functions/homebase-import-recipe/page.ts';

const html = (data: unknown) => `<html><script type="application/ld+json">${JSON.stringify(data)}</script></html>`;
const page = (body: BodyInit = 'ok', init: ResponseInit = {}) => new Response(body, { headers: { 'content-type': 'text/html; charset=utf-8' }, ...init });
const moved = (to: string) => new Response(null, { status: 302, headers: { location: to } });

/** Netz aus dem Gedächtnis: Adresse → Antwort. Merkt sich, was wirklich abgerufen wurde */
function net(pages: Record<string, () => Response>, names: Record<string, string[]> = {}): Net & { calls: string[]; options: RequestInit[] } {
  const calls: string[] = [];
  const options: RequestInit[] = [];
  return {
    calls,
    options,
    resolve: (host) => Promise.resolve(names[host] ?? ['93.184.216.34']),
    fetch: ((url: URL, init: RequestInit) => {
      calls.push(String(url));
      options.push(init);
      return Promise.resolve(pages[String(url)]!());
    }) as unknown as typeof fetch,
  };
}

describe('Link prüfen', () => {
  it.each(['javascript:alert(1)', 'data:text/html,x', 'file:///etc/passwd', 'ftp://a.de/', 'https://a.de:8443/', 'http://a.de:443/', 'https://kim:geheim@a.de/', 'a.de', '', null, 7, `https://a.de/${'x'.repeat(1000)}`])(
    'lehnt %s ab',
    (link) => expect(() => readLink(link)).toThrow('invalid_link'),
  );
  it('nimmt normale Links, auch mit ausgeschriebenem Standardport', () => {
    expect(readLink('https://a.de:443/kuchen?x=1').href).toBe('https://a.de/kuchen?x=1');
  });
});

describe('interne Adressen', () => {
  it.each(['http://localhost/', 'http://127.0.0.1/', 'http://2130706433/', 'http://0x7f.1/', 'http://0177.0.0.1/', 'http://169.254.169.254/latest', 'http://[::1]/', 'http://[::ffff:10.0.0.1]/', 'http://drucker/', 'http://nas.local/', 'http://nas.fritz.home/', 'http://metadata.google.internal/', 'http://localhost./', 'http://localhost../', 'http://a.local../', 'http://x.localhost/', 'http://8.8.8.8/'])(
    'ruft %s nie ab',
    async (link) => {
      const n = net({});
      await expect(loadPage(readLink(link), n)).rejects.toThrow('unreachable');
      expect(n.calls).toEqual([]);
    },
  );
  it('ein Name mit auch nur einer internen Adresse wird nicht abgerufen', async () => {
    for (const found of [['127.0.0.1'], ['93.184.216.34', '10.0.0.5'], ['fd00::1'], ['2606:4700::1', '::ffff:127.0.0.1'], []]) {
      const n = net({}, { 'boese.example': found });
      await expect(loadPage(readLink('https://boese.example/'), n)).rejects.toThrow('unreachable');
      expect(n.calls).toEqual([]);
    }
  });
  it.each(['0.0.0.0', '10.1.2.3', '100.64.0.1', '100.127.255.255', '127.0.0.1', '169.254.169.254', '172.16.0.1', '172.31.255.255', '192.168.1.1', '192.0.0.8', '192.0.2.1', '198.18.0.1', '198.19.9.9', '198.51.100.1', '203.0.113.9', '224.0.0.1', '255.255.255.255', '256.1.1.1', '::', '::1', '::ffff:8.8.8.8', '64:ff9b::8.8.8.8', 'fc00::1', 'fd12::1', 'fe80::1', 'ff02::1', '2001::1', '2001:0:1::', '2001:db8::1', '2002:7f00:1::', '3fff:1::', '4000::1', 'fe80::1%eth0', 'quatsch', ''])(
    '%s ist nicht öffentlich',
    (address) => expect(isPublicAddress(address)).toBe(false),
  );
  it.each(['8.8.8.8', '100.63.0.1', '100.128.0.1', '172.15.0.1', '172.32.0.1', '192.0.66.2', '198.20.0.1', '104.20.23.154', '2606:4700:10::6814:179a', '2a00:1450:4001:80b::200e', '2001:4860:4860::8888'])(
    '%s ist öffentlich',
    (address) => expect(isPublicAddress(address)).toBe(true),
  );
  it('gewöhnliche Namen gehen', () => {
    for (const name of ['www.chefkoch.de', 'home.example.com', 'localhost.de', 'xn--kche-0ra.de', '1und1.de']) expect(isPublicName(name)).toBe(true);
  });
});

describe('Abruf', () => {
  it('prüft jede Weiterleitung neu', async () => {
    const n = net({ 'https://a.de/': () => moved('http://169.254.169.254/') });
    await expect(loadPage(readLink('https://a.de/'), n)).rejects.toThrow('unreachable');
    expect(n.calls).toEqual(['https://a.de/']);
    const m = net({ 'https://a.de/': () => moved('https://intern.de/') }, { 'intern.de': ['192.168.0.1'] });
    await expect(loadPage(readLink('https://a.de/'), m)).rejects.toThrow('unreachable');
    expect(m.calls).toEqual(['https://a.de/']);
    for (const to of ['file:///etc/passwd', 'https://b.de:22/', 'https://x:y@b.de/', '']) {
      await expect(loadPage(readLink('https://a.de/'), net({ 'https://a.de/': () => moved(to || 'http://:') }))).rejects.toThrow('unreachable');
    }
  });
  it('hört nach der Zeit auf, auch wenn die Namensauflösung hängt', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockImplementation(() => { const c = new AbortController(); setTimeout(() => c.abort(), 20); return c.signal; });
    await expect(loadPage(readLink('https://a.de/'), { ...net({}), resolve: () => new Promise(() => undefined) })).rejects.toThrow('unreachable');
    expect(timeout).toHaveBeenCalledWith(10_000);
    timeout.mockRestore();
  });
  it('folgt höchstens drei Weiterleitungen, auch ohne Rechnernamen', async () => {
    const n = net({ 'https://a.de/0': () => moved('/1'), 'https://a.de/1': () => moved('/2'), 'https://a.de/2': () => moved('/3'), 'https://a.de/3': () => page('da') });
    expect(await loadPage(readLink('https://a.de/0'), n)).toBe('da');
    const loop = net({ 'https://a.de/': () => moved('/') });
    await expect(loadPage(readLink('https://a.de/'), loop)).rejects.toThrow('unreachable');
    expect(loop.calls).toHaveLength(4);
  });
  it('schickt nichts über die Person mit und folgt nie von selbst', async () => {
    const n = net({ 'https://a.de/': () => page() });
    await loadPage(readLink('https://a.de/'), n);
    expect(n.options[0]!.redirect).toBe('manual');
    expect(Object.keys(n.options[0]!.headers as object)).toEqual(['Accept', 'Accept-Language', 'User-Agent']);
    expect(n.options[0]!.signal).toBeInstanceOf(AbortSignal);
  });
  it('bricht bei mehr als 3 MB ab, ohne den Rest zu lesen', async () => {
    let sent = 0;
    const endless = new ReadableStream<Uint8Array>({
      pull(controller) {
        sent++;
        controller.enqueue(new Uint8Array(1024 * 1024));
      },
    });
    await expect(loadPage(readLink('https://a.de/'), net({ 'https://a.de/': () => page(endless) }))).rejects.toThrow('no_recipe');
    expect(sent).toBeLessThan(8);
  });
  it('nur HTML, Fehler haben einen klaren Grund', async () => {
    const reason = (response: () => Response) => loadPage(readLink('https://a.de/'), net({ 'https://a.de/': response })).catch((e: Error) => e.message);
    expect(await reason(() => page('{}', { headers: { 'content-type': 'application/json' } }))).toBe('no_recipe');
    expect(await reason(() => page('', { headers: {} }))).toBe('no_recipe');
    expect(await reason(() => page('', { status: 403 }))).toBe('blocked');
    expect(await reason(() => page('', { status: 429 }))).toBe('blocked');
    expect(await reason(() => page('', { status: 404 }))).toBe('unreachable');
    expect(await reason(() => { throw new TypeError('https://a.de/ geheim'); })).toBe('unreachable');
  });
  it('liest auch alte Zeichensätze', async () => {
    const latin = new Uint8Array([...'Kuchen f'].map((c) => c.charCodeAt(0)).concat(0xfc, 0x72));
    expect(await loadPage(readLink('https://a.de/'), net({ 'https://a.de/': () => page(latin, { headers: { 'content-type': 'text/html; charset=iso-8859-1' } }) }))).toBe('Kuchen für');
    expect(await loadPage(readLink('https://a.de/'), net({ 'https://a.de/': () => page('ü', { headers: { 'content-type': 'text/html; charset=quatsch' } }) }))).toBe('ü');
  });
});

describe('Rezept finden', () => {
  it('liest Titel, Portionen, Zeit, Zutaten und Schritte und sonst nichts', () => {
    const recipe = findRecipe(html({
      '@context': 'https://schema.org',
      '@graph': [
        { '@type': 'WebPage', name: 'Seite' },
        {
          '@type': ['Thing', 'Recipe'], name: 'K&auml;sekuchen &amp; Co', image: 'https://a.de/bild.jpg', author: { name: 'Alex' }, recipeYield: ['12', '12 Stücke'], totalTime: 'PT1H30M',
          recipeIngredient: ['200&nbsp;g Mehl', '<b>3</b> Eier', '  ', '½ Zitrone'],
          recipeInstructions: [
            { '@type': 'HowToSection', name: 'Teig', itemListElement: [{ '@type': 'HowToStep', name: 'Kurz', text: 'Mehl mischen.' }] },
            { '@type': 'HowToStep', text: '<p>Backen.</p><p>Abkühlen lassen.</p>' },
          ],
        },
      ],
    }));
    expect(recipe).toEqual({ title: 'Käsekuchen & Co', servings: 12, minutes: 90, ingredients: ['200 g Mehl', '3 Eier', '½ Zitrone'], steps: ['Teig', 'Mehl mischen.', 'Backen.', 'Abkühlen lassen.'] });
  });
  it('versteht andere Schreibweisen', () => {
    const recipe = findRecipe(`<SCRIPT id=x type=application/ld+json>{"@type":"http://schema.org/Recipe","name":"Suppe","prepTime":"PT15M","cookTime":"PT20M","recipeYield":"für 4 Personen","recipeIngredient":"1 Zwiebel\\n2 Karotten","recipeInstructions":"Schneiden.<br>Kochen
und essen."}</SCRIPT>`);
    expect(recipe).toEqual({ title: 'Suppe', servings: 4, minutes: 35, ingredients: ['1 Zwiebel', '2 Karotten'], steps: ['Schneiden.', 'Kochen und essen.'] });
  });
  it('kommt mit üblichen Eigenheiten zurecht', () => {
    const one = (more: object) => findRecipe(html({ '@type': 'Recipe', name: 'x', recipeIngredient: ['1 Ei'], ...more }));
    expect(one({ recipeIngredient: ['1 Kartoffel\u00adsalat', '2 Kar&shy;toffeln', 'Ei \ud800 &#xd800;', '1 👨‍👩‍👧'] }).ingredients).toEqual(['1 Kartoffelsalat', '2 Kartoffeln', 'Ei', '1 👨‍👩‍👧']);
    expect(one({ recipeIngredient: [], ingredients: ['2 Eier'] }).ingredients).toEqual(['2 Eier']);
    expect(one({ recipeInstructions: [{ text: 'Rühren.', itemListElement: [] }] }).steps).toEqual(['Rühren.']);
    expect(one({ recipeInstructions: [[{ text: 'Eins.' }, { text: 'Zwei.' }]] }).steps).toEqual(['Eins.', 'Zwei.']);
    expect(one({ recipeYield: { value: { toString: 1, valueOf: 1 } } }).servings).toBeNull();
    expect(one({ recipeYield: { value: 6 } }).servings).toBe(6);
    for (const [time, minutes] of [['P0Y0M0DT0H35M0.000S', 35], ['PT3600S', 60], ['PT1.5H', 90], ['P1D', 1440], ['bald', null]] as const) expect(one({ totalTime: time }).minutes).toBe(minutes);
    const json = '{"@type":"Recipe","name":"x","recipeIngredient":["1 Ei"]}';
    for (const [type, text] of [['application/ld&#x2B;json', json], ['application/ld+json', `//<![CDATA[\n${json}\n//]]>`], ['application/ld+json', `<!-- ${json} -->`], ['application/ld+json', `${json};`], ['application/ld+json', `${' '.repeat(500_000)}/* <![CDATA[ */ ${json}`]]) {
      expect(findRecipe(`<script type="${type}">${text}</script>`).ingredients).toEqual(['1 Ei']);
    }
  });
  it('überspringt kaputte Blöcke und Rezepte ohne Zutaten', () => {
    const teaser = html({ '@type': 'Recipe', name: 'Nur ein Hinweis', recipeInstructions: 'Lies weiter.' });
    expect(findRecipe(`<script type="application/ld+json">{kaputt</script>${teaser}${html([{ '@type': 'Recipe', name: 'Richtig', recipeIngredient: ['1 Ei'] }])}`).title).toBe('Richtig');
    expect(findRecipe(teaser).title).toBe('Nur ein Hinweis');
  });
  it.each(['', '<html>Rezept: 200 g Mehl</html>', '<script type="application/ld+json">{"@type":"Recipe","recipeIngredient":["1 Ei"]}', html({ '@type': 'Recipe', name: 'Leer' }), html({ '@type': 'RecipeList', recipeIngredient: ['1 Ei'] }), html(null)])('ohne Rezeptdaten klar abgelehnt (%#)', (text) =>
    expect(() => findRecipe(text)).toThrow('no_recipe'),
  );
  it('begrenzt Zahl und Länge', () => {
    const recipe = findRecipe(html({ '@type': 'Recipe', name: 'x'.repeat(5000), recipeYield: 5000, totalTime: 'P999D', recipeIngredient: Array.from({ length: 500 }, () => 'y'.repeat(900)), recipeInstructions: Array.from({ length: 900 }, () => 'z'.repeat(900)) }));
    expect(recipe.title).toHaveLength(200);
    expect(recipe.servings).toBeNull();
    expect(recipe.minutes).toBeNull();
    expect(recipe.ingredients).toHaveLength(100);
    expect(recipe.ingredients[0]).toHaveLength(300);
    expect(recipe.steps.length).toBeLessThanOrEqual(200);
    expect(recipe.steps.join('\n').length).toBeLessThanOrEqual(20_000);
  });
  it('bleibt auch bei bösartigen Seiten schnell', () => {
    const started = performance.now();
    const evil = [
      '<script'.repeat(400_000),
      '<script type="application/ld+json">'.repeat(80_000),
      html({ '@type': 'Recipe', recipeIngredient: ['<'.repeat(500_000), '&#'.repeat(500_000)], recipeInstructions: `${'<br '.repeat(300_000)}` }),
      `<script type="application/ld+json">${'['.repeat(1_000_000)}</script>`,
      `<script type="application/ld+json">${'['.repeat(3000)}${']'.repeat(3000)}</script>`,
      `<script type="application/ld+json">[${'{},'.repeat(700_000)}{}]</script>`,
    ];
    for (const text of evil) {
      try {
        findRecipe(text);
      } catch {
        // kein Rezept ist in Ordnung, nur hängen darf es nicht
      }
    }
    expect(performance.now() - started).toBeLessThan(3000);
  });
});
