import { describe, expect, it } from 'vitest';
import css from '@/styles/tokens.css?raw';
import { CARD, isNoteColor, NOTE_COLORS, noteTint, recentColors, RECENT_MAX, rememberColor } from './colors';
import { addStroke, drawStroke, redo, strokeWidth, undo, type Sheet, type Stroke } from './drawing';
import { importRules } from './importRules';
import { addressesIn, cleanAddress, isYouTube, siteName } from '@/shared/lib/links';
import { rehypeLinkCards } from './markdown';
import { AUDIO_BITS, AUDIO_MAX_SECONDS, AUDIO_STOP_BYTES, clock, recordedFile, recordingType } from './recording';

const light = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((at) => {
    const c = parseInt(hex.slice(at, at + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};
const contrast = (a: string, b: string) => {
  const [low, high] = [light(a), light(b)].sort((x, y) => x - y);
  return (high! + 0.05) / (low! + 0.05);
};

describe('Farben der Notizen', () => {
  // Aus der echten Datei: Ändert jemand ein Token, fällt es hier auf
  const token = (name: string, dark: boolean) => new RegExp(`--${name}: (#[0-9a-f]{6})`).exec(dark ? css.slice(css.indexOf('.dark {')) : css)![1]!;

  it('Text bleibt auf JEDER Farbe lesbar, hell und dunkel (mind. 4,5:1)', () => {
    expect(CARD).toEqual({ light: token('card', false), dark: token('card', true) });
    const steps = ['00', '22', '44', '66', '88', 'aa', 'cc', 'ee', 'ff'];
    const all = [...Object.keys(NOTE_COLORS), ...steps.flatMap((r) => steps.flatMap((g) => steps.map((b) => `#${r}${g}${b}`)))];
    let worst = 99;
    for (const color of all) {
      const style = noteTint(color).style!;
      for (const dark of [false, true]) {
        const ground = style[dark ? '--tint-dark' : '--tint-light']!;
        for (const name of ['foreground', 'tint-muted']) worst = Math.min(worst, contrast(token(name, dark), ground));
      }
    }
    expect(worst).toBeGreaterThanOrEqual(4.5);
  });

  it('nimmt nur, was auch die Datenbank nimmt', () => {
    for (const ok of ['rot', 'lila', '#00ff7f']) expect(isNoteColor(ok)).toBe(true);
    for (const bad of ['', 'grau', 'constructor', '#fff', '#00FF7F', '#00ff7f;', 'url(x)', 'red', null, 7]) expect(isNoteColor(bad)).toBe(false);
    expect(noteTint('url(x)')).toEqual({});
    expect(noteTint(undefined)).toEqual({});
    const read = (color: unknown) => importRules.notes!.read({ title: 'x', body_md: '', visibility: 'household', color } as never, {} as never)!.color;
    expect(read('#123abc')).toBe('#123abc');
    expect(read('javascript:1')).toBeNull();
    expect(read(undefined)).toBeNull();
  });

  it('merkt sich die letzten eigenen Farben, jede einmal', () => {
    const box = new Map<string, string>();
    const storage = { getItem: (k: string) => box.get(k) ?? null, setItem: (k: string, v: string) => void box.set(k, v) };
    for (let i = 0; i < 8; i++) rememberColor(`#00000${i}`, storage);
    rememberColor('#000004', storage);
    expect(recentColors(storage)).toEqual(['#000004', '#000007', '#000006', '#000005', '#000003', '#000002']);
    expect(recentColors(storage)).toHaveLength(RECENT_MAX);
    expect(recentColors({ getItem: () => 'kaputt' })).toEqual([]);
    expect(recentColors({ getItem: () => '["rot","#ABCDEF",3,"#abcdef"]' })).toEqual(['#abcdef']);
  });
});

describe('Links', () => {
  it('nur Webseiten, fehlendes https wird ergänzt', () => {
    expect(cleanAddress(' beispiel.de/a b')).toBeNull();
    expect(cleanAddress(' www.beispiel.de ')).toBe('https://www.beispiel.de/');
    expect(cleanAddress('beispiel.de:8080/x')).toBe('https://beispiel.de:8080/x');
    expect(cleanAddress('HTTP://beispiel.de')).toBe('http://beispiel.de/');
    expect(cleanAddress('https://beispiel.de/a_(b)')).toBe('https://beispiel.de/a_%28b%29');
    for (const bad of ['', 'hallo', 'javascript:alert(1)', 'JaVaScRiPt:alert(1)', 'data:text/html,x', 'file:///c:/x', 'ftp://beispiel.de', 'mailto:a@example.com', 'https://bank.de@boese.example/', 'https://']) {
      expect(cleanAddress(bad), bad).toBeNull();
    }
  });
  it('findet Adressen im Text ohne die Satzzeichen dahinter', () => {
    const text = 'Siehe https://beispiel.de/x. Oder (www.beispiel.de)!';
    expect(addressesIn(text).map((a) => text.slice(a.from, a.to))).toEqual(['https://beispiel.de/x', 'www.beispiel.de']);
  });
  it('Klammern gehören zur Adresse, wenn sie dort aufgehen', () => {
    const found = (text: string) => addressesIn(text).map((a) => text.slice(a.from, a.to));
    expect(found('https://beispiel.de/wiki/Bank_(Möbel)')).toEqual(['https://beispiel.de/wiki/Bank_(Möbel)']);
    expect(found('(siehe https://beispiel.de/wiki/Bank_(Möbel)).')).toEqual(['https://beispiel.de/wiki/Bank_(Möbel)']);
    expect(addressesIn('https://beispiel.de/A_(B)')[0]!.href).toBe('https://beispiel.de/A_%28B%29');
  });
  it('erkennt YouTube nur an der echten Adresse', () => {
    for (const yes of ['https://www.youtube.com/watch?v=1', 'https://youtu.be/1', 'https://m.youtube.com/1']) expect(isYouTube(yes)).toBe(true);
    for (const no of ['https://youtube.com.boese.example/', 'https://notyoutube.com/', 'kaputt']) expect(isYouTube(no)).toBe(false);
    expect(siteName('https://www.beispiel.de/a')).toBe('beispiel.de');
  });
  it('große Fläche nur, wenn der Link allein in seiner Zeile steht', () => {
    const text = (value: string) => ({ type: 'text', value });
    const a = (href = 'https://beispiel.de') => ({ type: 'element', tagName: 'a', properties: { href }, children: [text('x')] });
    const br = { type: 'element', tagName: 'br', children: [] };
    const run = (...children: object[]) => {
      const tree = { type: 'root', children: [{ type: 'element', tagName: 'p', children }] } as never as { children: { tagName: string; properties?: { dataCard?: string }; children: { value?: string; tagName?: string }[] }[] };
      rehypeLinkCards()(tree as never);
      return tree.children.map((n) => (n.properties?.dataCard ? 'CARD' : n.children.map((c) => c.value ?? c.tagName).join('')));
    };
    expect(run(a())).toEqual(['CARD']);
    expect(run(text('oben'), br, text('\n'), a(), br, text('unten'), br, text('mehr'))).toEqual(['oben', 'CARD', 'untenbrmehr']);
    expect(run(text('siehe '), a())).toEqual(['siehe a']);
    expect(run(a(), text(' '), a())).toEqual(['a a']);
    expect(run(a('mailto:a@example.com'))).toEqual(['a']);
  });
});

describe('Zeichnen', () => {
  const stroke = (color: string): Stroke => ({ tool: 'pen', color, width: 9, points: [{ x: 1, y: 1 }] });
  it('Rückgängig und Wiederholen; ein neuer Strich vergisst das Zurückgenommene', () => {
    let sheet: Sheet = { strokes: [], undone: [] };
    expect(undo(sheet)).toEqual(sheet);
    for (const c of ['a', 'b', 'c']) sheet = addStroke(sheet, stroke(c));
    sheet = undo(undo(sheet));
    expect(sheet.strokes.map((s) => s.color)).toEqual(['a']);
    sheet = redo(sheet);
    expect(sheet.strokes.map((s) => s.color)).toEqual(['a', 'b']);
    sheet = addStroke(sheet, stroke('d'));
    expect(redo(sheet).strokes.map((s) => s.color)).toEqual(['a', 'b', 'd']);
  });
  it('der Radierer malt auf Papier weiß und nimmt auf Fotos nur Gezeichnetes weg', () => {
    const seen: string[] = [];
    const ctx = { globalCompositeOperation: 'source-over', strokeStyle: '', save() {}, restore() {}, beginPath() {}, moveTo() {}, quadraticCurveTo() {}, lineTo() {}, stroke() { seen.push(`${this.globalCompositeOperation} ${this.strokeStyle}`); this.globalCompositeOperation = 'source-over'; } };
    const rub: Stroke = { ...stroke('x'), tool: 'eraser' };
    drawStroke(ctx as never, rub, true);
    drawStroke(ctx as never, rub, false);
    expect(seen).toEqual(['source-over #ffffff', 'destination-out #ffffff']);
    expect(strokeWidth('pen', 1, { width: 480, height: 900 })).toBe(4.5);
  });
});

describe('Aufnahmen', () => {
  it('das sparsame WebM zuerst, sonst MP4; gespeichert ohne Zusatz in der Dateiart', () => {
    expect(recordingType(() => true)).toBe('audio/webm;codecs=opus');
    expect(recordingType((x) => x.includes('mp4'))).toBe('audio/mp4;codecs=mp4a.40.2');
    expect(recordingType(() => false)).toBeNull();
    const data = new ArrayBuffer(1);
    expect(recordedFile(data, 'audio/webm;codecs=opus')).toMatchObject({ type: 'audio/webm', ext: 'webm' });
    expect(recordedFile(data, 'audio/mp4;codecs=mp4a.40.2')).toMatchObject({ type: 'audio/mp4', ext: 'm4a' });
  });
  it('fünf Minuten Sprache passen mit viel Reserve', () => {
    expect((AUDIO_BITS / 8) * AUDIO_MAX_SECONDS * 3).toBeLessThan(AUDIO_STOP_BYTES);
    expect(clock(83.9)).toBe('1:23');
    expect(clock(300)).toBe('5:00');
  });
});
