import { getSchema } from '@tiptap/react';
import type { Node } from '@tiptap/pm/model';
import { EditorState, Plugin, TextSelection, type Transaction } from '@tiptap/pm/state';
import { addColumnAfter, addRowAfter, deleteColumn, deleteRow, CellSelection, tableEditing } from '@tiptap/pm/tables';
import { describe, expect, it } from 'vitest';
import { cleanContent, deriveTitle, hasChanges, toDraft } from '../data/content';
import { plainText, withoutTitleLine } from '../data/markdown';
import { audioAlt, audioSeconds, cleanAlt, hasSidePhoto, isPhotoLine, newPhotoAlt, photoLook, photoPaths, withPhotoLook, type PhotoSide } from '../data/photoText';
import { isUntouched, loadNote, pastedContent } from './editor';
import { parseNote } from './parse';
import { extensions } from './schema';
import { linkAt, linkStart, removeLink, setLink } from './link';
import { countPhotos, insertPhotos, movePhoto, placeDrawing, selectPhotoAbove } from './photo';
import { fixHeaders, insertTable, removalAt, tableAt } from './table';
import { createWriter, outline } from './write';

const schema = getSchema(extensions);

function load(text: string) {
  const parsed = parseNote(text);
  if (!parsed) throw new Error(`Der Editor kann das nicht: ${text.slice(0, 80)}`);
  const doc = schema.nodeFromJSON(parsed.doc);
  doc.check();
  return { doc, write: createWriter(text, parsed, doc) };
}
const read = (text: string) => load(text).doc;
/** Schreibt alles neu, als hätte man jede Stelle angefasst */
function rewrite(text: string): string {
  const { doc } = load(text);
  const other = load('anderer Text');
  return other.write(doc);
}
function edit(text: string, change: (tr: Transaction, doc: Node) => Transaction): string {
  const { doc, write } = load(text);
  const state = EditorState.create({ doc });
  return write(state.apply(change(state.tr, doc)).doc);
}
function find(doc: Node, text: string): number {
  let at = -1;
  doc.descendants((node, pos) => {
    if (at < 0 && node.isText && node.text!.includes(text)) at = pos + node.text!.indexOf(text);
  });
  if (at < 0) throw new Error(`nicht gefunden: ${text}`);
  return at;
}
const insert = (where: string, what: string) => (tr: Transaction, doc: Node) => tr.insertText(what, find(doc, where) + where.length);

const HOUSE = '22222222-2222-4222-8222-222222222222';
const PATH_A = `${HOUSE}/notizen/44444444-4444-4444-8444-444444444444.webp`;
const PATH_B = `${HOUSE}/privat/${HOUSE}/55555555-5555-4555-8555-555555555555.jpg`;
const [A, B] = [`![Foto](datei:${PATH_A})`, `![Foto](datei:${PATH_B})`];
/** Neue Fotos kommen in der Größe „Mittel“ */
const asNew = (photo: string) => photo.replace('Foto', 'Foto, links, 50 Prozent');
const [NEW_A, NEW_B] = [asNew(A), asNew(B)];

const photo = (path: string) => ({ path, alt: newPhotoAlt('Foto') });

const NOTES = [
  'Eine Zeile',
  'eins\nzwei\n\ndrei\n\n\nvier',
  '\n\nbeginnt mit Leerzeilen\n\n',
  '# Titel\ndirekt darunter\n\n## Zweite\n\nText',
  'Titel\n=====\n\nText',
  '* a\n* b\n\n+ c\n+ d',
  '- a\n\n- b\n\n- c',
  '- a\n  weiter\n  - b\n    - c\n- d',
  '- [ ] Milch\n- [x] Brot\n  - [ ] dunkel\n- [X] **Käse** 200 g\n\nEnde',
  '- [ ] \n- [ ] a\n- [ ]\n- [x] ',
  '- a\n- [ ] b\n- c',
  '- a\n* b\n- c',
  '- 2024. gut\n- # Titel\n- - a\n- [ ] \n  - b',
  '9. a\n10. b\n11. c\n\n1) x\n2) y',
  '- "https://x.de/a*\n  - b\n\n  c www.x.de/*\n- (kim@probe.test)',
  '2024. gut\n\n- 2024 gut',
  '**fett** *kursiv* _auch_ ~~weg~~ `code` **`beides`** ***alles***',
  '**fett\nüber zwei Zeilen**',
  '**Wort:**text und **Wort:** Text',
  '**offen bleibt offen\n- **eins\n- zwei**',
  '5 * 3 = 15 und a_b_c, 100 % & <b>nicht fett</b> <3',
  '\\*kein Kursiv\\* C:\\Ordner\\neu 1\\. x',
  'https://x.de/a_b_c?x=1&y=2 und www.x.de, kim@probe.test',
  '[Seite](https://x.de "Titel") <https://y.de> [ä](https://x.de/ä)',
  '> Zitat\n> zweite\n>\n> - a\n> - b\n\ndanach',
  '```js\nconst a = 1;\n\n  b();\n```\ndanach',
  '```\noffen',
  '    eingerückt',
  'a\n\n---\n\nb\n***\nc',
  'a  \nb\\\nc',
  '  - eingerückt\n  - Liste\n\nText',
  '- a\n\n  zweiter Absatz\n\n  ```\n  code\n\n  mehr\n  ```\n- b',
  'Einkauf:\n- Milch\n- Eier\nweiter im Punkt\n\nFertig 👍🏽',
  '#kein Titel\n#### Titel ####\n1.kein Punkt',
  '- \\--\n- \\[ ] kein Kästchen\n- [x\\] a',
  '```\n[x]: kein Verweis\n```',
  '<u>unter</u> und **<u>beides</u>** x<u>mitten</u>drin <u>offen, </u>zu <u>*a* b</u>',
  '| a | b |\n|---|---|\n| 1 | 2 |',
  'davor\n\n| Zimmer | **Farbe** |  |\n| :-- | --: | :-: |\n| Flur | 2,5 \\| 3 | `x\\|y` |\n| Bad |\n\ndanach',
  'a | b\n- | -\n1 | <u>2</u>\n\n- x\n\n  | c |\n  | --- |\n  | - d |',
  A,
  `${A}\n${B}`,
  `oben\nzwei\n${A}\nunten **fett**\n  mehr  \n${B}  \nEnde`,
  `\n${A}\n\n\n${B}\n- a\n- b\n\n${A}\n\n---\n${B}\n> Zitat\n\n| a |\n| --- |\n${''}\n${A}\n`,
  '',
  '   ',
];

const LONG_LIST = Array.from({ length: 400 }, (_, i) => `${i % 7 === 3 ? '  ' : ''}- [${i % 3 ? ' ' : 'x'}] Punkt ${i} mit **fett ${i}** & 2 * 3`).join('\n');
const LONG_TEXT = Array.from({ length: 60 }, (_, i) => `${NOTES[i % 22]}\n\n${LONG_LIST.split('\n').slice(i * 3, i * 3 + 9).join('\n')}`).join('\n\n');

describe('Öffnen verändert nichts', () => {
  it.each([...NOTES, LONG_LIST, LONG_TEXT].map((n) => [n.slice(0, 40), n]))('%j', (_name, note) => {
    const { doc, write } = load(note);
    expect(write(doc)).toBe(note);
    // auch ein gleiches, neu gebautes Dokument und eine reine Cursorbewegung
    expect(write(schema.nodeFromJSON(doc.toJSON()))).toBe(note);
    const state = EditorState.create({ doc });
    expect(write(state.apply(state.tr.setSelection(TextSelection.atEnd(state.doc))).doc)).toBe(note);
  });

  it('ohne Änderung wird nie gespeichert, auch bei Text, den die App heute anders bereinigen würde', () => {
    for (const body of [...NOTES, LONG_LIST, LONG_TEXT, 'alt\r\nWindows', 'mit \u0000 Null', 'x'.repeat(60_000), '![b](https://x.de/a.png)']) {
      const stored = { title: '  Mein  Titel ', body_md: body, tags: ['#a', 'A'] };
      const opened = toDraft(stored);
      const loaded = loadNote(body);
      const text = loaded ? createWriter(body, loaded.parsed, schema.nodeFromJSON(loaded.parsed.doc))(schema.nodeFromJSON(loaded.parsed.doc)) : body;
      expect(hasChanges({ ...opened, body_md: text }, opened, stored)).toBe(false);
      expect(hasChanges({ ...opened, body_md: `${text}!` }, opened, stored)).toBe(true);
    }
    const saved = cleanContent({ title: '', body_md: 'a', tags: [] });
    // geändert, gespeichert und zurück auf den ersten Stand: das ist wieder eine Änderung
    expect(hasChanges(toDraft(saved), { title: '', body_md: 'b', tags: [] }, { ...saved, title: 'b', body_md: 'b' })).toBe(true);
  });

  it('getippt und wieder gelöscht: wieder genau der alte Text', () => {
    for (const note of NOTES.filter((n) => /[a-z]/i.test(n))) {
      const { doc, write } = load(note);
      let state = EditorState.create({ doc });
      const at = TextSelection.atEnd(doc).from;
      // Unter einem Foto am Ende entstünde erst eine neue Zeile
      if (!doc.resolve(at).parent.isTextblock) continue;
      state = state.apply(state.tr.insertText('x', at));
      expect(write(state.doc)).not.toBe(note);
      state = state.apply(state.tr.delete(at, at + 1));
      expect(write(state.doc)).toBe(note);
    }
  });
});

describe('Platzhaltertext', () => {
  it('erscheint nur, solange gar nichts dasteht', () => {
    expect(isUntouched(read(''))).toBe(true);
    const blank = schema.nodes.paragraph!.create();
    const blocks = [
      schema.nodes.taskList!.create(null, schema.nodes.taskItem!.create(null, blank)),
      schema.nodes.bulletList!.create(null, schema.nodes.listItem!.create(null, blank)),
      schema.nodes.heading!.create({ level: 2 }),
      schema.nodes.blockquote!.create(null, blank),
      schema.nodes.horizontalRule!.create(),
    ];
    for (const block of blocks) expect(isUntouched(schema.nodes.doc!.create(null, block)), block.type.name).toBe(false);
    expect(isUntouched(schema.nodes.doc!.create(null, [blank, blank]))).toBe(false);
    expect(isUntouched(read('| a | b |\n| --- | --- |\n|  |  |'))).toBe(false);
    expect(isUntouched(read(A!))).toBe(false);
    expect(isUntouched(read('Text'))).toBe(false);
  });
});

describe('Neu geschrieben bedeutet es dasselbe', () => {
  it.each([...NOTES, LONG_LIST, LONG_TEXT].map((n) => [n.slice(0, 40), n]))('%j', (_name, note) => {
    expect(outline(read(rewrite(note)))).toEqual(outline(read(note)));
  });

  it('schlichter Text bekommt keine Rückstriche', () => {
    for (const text of ['5 * 3 = 15', 'a_b_c & d', '100 % <3', 'https://x.de/a_b_c?x=1&y=2', 'z. B. so - oder so', '[ ] kein Punkt', '#hashtag']) {
      expect(rewrite(text)).toBe(text);
    }
  });
});

it('ein früher abgeleiteter Titel mit Rückstrich gilt weiter als abgeleitet', () => {
  const note = { title: '1\\. Januar', body_md: '1\\. Januar\nText', tags: [] };
  expect(toDraft(note).title).toBe('');
  expect(hasChanges(toDraft(note), toDraft(note), note)).toBe(false);
  expect(withoutTitleLine(note.title, note.body_md).trim()).toBe('Text');
});

it('Übersicht und Titel zeigen geschützte Zeichen ohne Rückstrich', () => {
  expect(plainText('a\n\\- kein \\*Punkt\\* C:\\Ordner **Wort:**&#116;ext')).toBe('a\n- kein *Punkt* C:\\Ordner Wort:text');
});

describe('Nur die geänderte Stelle wird neu geschrieben', () => {
  it('Text in einer Notiz mit eigenwilliger Schreibweise', () => {
    const note = 'Titel\n=====\n* eins\n* zwei\n\n\n__fett__ und _kursiv_\nletzte Zeile\n***\nEnde\n';
    expect(edit(note, insert('letzte Zeile', '!'))).toBe(note.replace('letzte Zeile\n', 'letzte Zeile!\n\n'));
    expect(edit(note, insert('eins', '!'))).toBe(note.replace('eins', 'eins!'));
    expect(edit(note, insert('Ende', '!')).trimEnd()).toBe(note.replace('Ende', 'Ende!').trimEnd());
  });

  it('ein Häkchen in einer langen Liste ändert genau eine Zeile', () => {
    const note = LONG_LIST.replaceAll('- [', '* [');
    const { doc, write } = load(note);
    let pos = -1;
    doc.descendants((node, at) => {
      if (pos < 0 && node.type.name === 'taskItem' && node.textContent.startsWith('Punkt 200 ')) pos = at;
    });
    const state = EditorState.create({ doc });
    const text = write(state.apply(state.tr.setNodeMarkup(pos, undefined, { checked: true })).doc);
    const [before, after] = [note.split('\n'), text.split('\n')];
    expect(after.length).toBe(before.length);
    const changed = after.flatMap((line, i) => (line === before[i] ? [] : [line]));
    // Punkt 199 ist ein Unterpunkt davor, 200 steht für sich
    expect(changed).toEqual(['* [x] Punkt 200 mit **fett 200** & 2 * 3']);
  });

  it('neue Zeilen und Leerzeilen', () => {
    const split = (text: string, after: string, more: string) =>
      edit(text, (tr, doc) => {
        const at = find(doc, after) + after.length;
        tr.split(at);
        return tr.insertText(more, at + 2);
      });
    expect(split('a\nb', 'a', 'neu')).toBe('a\nneu\nb');
    expect(split('a', 'a', '- kein Punkt')).toBe('a\n\\- kein Punkt');
    expect(split('a', 'a', '===')).toBe('a\n\\===');
  });
});

it('eingefügter Text behält Leerzeichen am Rand und wird durch Einrücken nicht zu Code', () => {
  const lines = (text: string) => pastedContent(text).map((n) => `${n.type}:${(n.content ?? []).map((c) => c.text ?? '').join('')}`);
  expect(lines(' Welt ')).toEqual(['paragraph: Welt ']);
  expect(lines(' ')).toEqual(['paragraph: ']);
  expect(lines('    Text')).toEqual(['paragraph:Text'.replace(':', ':    ')]);
  expect(lines('a\n\n    b')).toEqual(['paragraph:a', 'paragraph:', 'paragraph:    b']);
  expect(pastedContent('- [ ] a\r\n- [x] b')[0]!.type).toBe('taskList');
  expect(lines('```\ncode\n```')[0]).toMatch(/^codeBlock/);
});

it('eine Raute am Ende einer Überschrift bleibt stehen', () => {
  expect(edit('# Titel', insert('Titel', ' #'))).toBe('# Titel \\#');
});

it('eine Linie, die in einen Listenpunkt wandert, bleibt ein Punkt', () => {
  const { doc, write } = load('a\n\n---\nb');
  const nodes: Node[] = [];
  doc.forEach((n) => void nodes.push(n));
  const item = schema.nodes.listItem!.create(null, [schema.nodes.paragraph!.create(), nodes[1]!]);
  const next = schema.nodes.doc!.create(null, [nodes[0]!, schema.nodes.bulletList!.create(null, item), nodes[2]!]);
  expect(outline(read(write(next)))).toEqual(outline(next));
});

describe('Tabellen', () => {
  const note = 'davor\n\n|Zimmer|Farbe  |\n|:-|-|\n|Flur|Grau   |\n|Bad | Weiß|\ndanach'.replace('\ndanach', '\n\ndanach');
  const spot = (doc: Node, text: string) => EditorState.create({ doc, selection: TextSelection.create(doc, find(doc, text)) });

  it('eine geänderte Zelle schreibt nur ihre Zeile neu', () => {
    expect(edit(note, insert('Grau', ' | hell'))).toBe(note.replace('|Flur|Grau   |', '| Flur | Grau \\| hell |'));
    expect(edit(note, insert('danach', '!'))).toBe(note + '!');
  });

  it('Zeilen und Spalten dazu und weg', () => {
    const run = (text: string, command: typeof addRowAfter) => {
      const { doc, write } = load(note);
      let state = spot(doc, text);
      command(state, (tr) => (state = state.apply(tr)));
      return write(state.doc);
    };
    expect(run('Flur', addRowAfter)).toBe(note.replace('|Grau   |\n', '|Grau   |\n|  |  |\n'));
    expect(run('Flur', deleteRow)).toBe(note.replace('|Flur|Grau   |\n', ''));
    expect(run('Bad', addColumnAfter)).toBe('davor\n\n| Zimmer |  | Farbe |\n| :--- | --- | --- |\n| Flur |  | Grau |\n| Bad |  | Weiß |\n\ndanach');
    expect(run('Weiß', deleteColumn)).toBe('davor\n\n| Zimmer |\n| :--- |\n| Flur |\n| Bad |\n\ndanach');
  });

  it('Löschen berücksichtigt alle markierten Zellen', () => {
    const doc = read('| a |  |\n| --- | --- |\n|  |  |\n|  | x |');
    const cells: number[] = [];
    doc.descendants((node, pos) => void (/^table(Cell|Header)$/.test(node.type.name) && cells.push(pos)));
    const marked = (from: number, to: number) => EditorState.create({ doc, selection: CellSelection.create(doc, cells[from]!, cells[to]!) });
    expect(removalAt(marked(2, 2), 'row')).toEqual({ whole: false, text: '' });
    expect(removalAt(marked(2, 4), 'row')).toEqual({ whole: false, text: 'x' });
    expect(removalAt(marked(0, 4), 'row')).toEqual({ whole: true, text: 'ax' });
    expect(removalAt(marked(0, 4), 'column')).toEqual({ whole: false, text: 'a' });
    expect(removalAt(marked(2, 3), 'column')).toEqual({ whole: true, text: 'ax' });
  });

  it('eine neue Tabelle steht für sich und bekommt eine Zeile darunter', () => {
    for (const start of ['', 'Text', '- a\n- b', '> Zitat', 'oben\n\nText']) {
      const { doc, write } = load(start);
      const state = EditorState.create({ doc, selection: TextSelection.atEnd(doc) });
      const next = state.apply(insertTable(state));
      next.doc.check();
      expect(tableAt(next.selection.$from)).toMatchObject({ row: 0, column: 0 });
      expect(next.doc.lastChild!.type.name).toBe('paragraph');
      const text = write(next.apply(next.tr.insertText('Kopf')).doc);
      expect(text).toBe(`${start}${start && '\n\n'}| Kopf |  |\n| --- | --- |\n|  |  |\n|  |  |`);
      expect(outline(read(text))).toEqual(outline(next.apply(next.tr.insertText('Kopf')).doc));
    }
  });
});

it('Übersicht und Titel zeigen Tabellen und Unterstrichenes lesbar', () => {
  expect(plainText('| Zimmer | <u>Farbe</u> |  |\n| --- | --- | --- |\n| Flur | 2 \\| 3 |  |')).toBe('Zimmer, Farbe\nFlur, 2 | 3');
  // Titel, die die App vorher so gespeichert hat, gelten weiter als abgeleitet
  expect(toDraft({ title: '| a | b |', body_md: '| a | b |\n|---|---|', tags: [] }).title).toBe('');
});

describe('Fotos', () => {
  const at = (doc: Node, text: string) => EditorState.create({ doc, selection: TextSelection.create(doc, find(doc, text)) });
  const paths = (doc: Node) => {
    const list: string[] = [];
    doc.descendants((node) => void (node.type.name === 'photo' && list.push(node.attrs.path as string)));
    return list;
  };

  it('einfügen: eigene Zeile unter der Schreibstelle, der Rest bleibt Zeichen für Zeichen', () => {
    const put = (text: string, where: string, list = [PATH_A]) => {
      const { doc, write } = load(text);
      const state = at(doc, where);
      const next = state.apply(insertPhotos(state, list.map(photo)));
      next.doc.check();
      expect(next.selection.$from.parent.type.name).toBe('paragraph');
      const out = write(next.doc);
      expect(outline(read(out))).toEqual(outline(next.doc));
      return out;
    };
    expect(put('eins\nzwei', 'eins')).toBe(`eins\n\n${NEW_A}\n\nzwei`);
    expect(put('* a\n* b\n\nEnde', 'a')).toBe(`* a\n* b\n\n${NEW_A}\n\nEnde`);
    expect(put('| a |\n|-|\n| b |', 'b', [PATH_A, PATH_B])).toBe(`| a |\n|-|\n| b |\n\n${NEW_A}\n\n${NEW_B}`);
    const { doc, write } = load('');
    const state = EditorState.create({ doc });
    expect(write(state.apply(insertPhotos(state, [photo(PATH_A)])).doc)).toBe(NEW_A);
    // nie im Text gewesen: ans Ende
    const long = load('eins\nzwei');
    const start = EditorState.create({ doc: long.doc });
    expect(long.write(start.apply(insertPhotos(start, [photo(PATH_A)], true)).doc)).toBe(`eins\nzwei\n\n${NEW_A}`);
    // Vorhandene Fotos behalten dabei ihre Größe, der Titel bleibt schlicht
    expect(put(`${B}\n\neins`, 'eins')).toBe(`${B}\n\neins\n\n${NEW_A}`);
    expect(deriveTitle(NEW_A)).toBe('Foto');
  });

  it('Text daneben ändern und Foto entfernen lässt alles andere stehen', () => {
    const note = `* a\n\noben\n${A}\nunten\n***\nEnde`;
    expect(edit(note, insert('unten', '!'))).toBe(`* a\n\noben\n${A}\n\nunten!\n\n***\nEnde`);
    expect(edit(note, insert('Ende', '!'))).toBe(note + '!');
    const removed = edit(note, (tr, doc) => {
      let pos = -1;
      doc.forEach((node, offset) => void (node.type.name === 'photo' && (pos = offset)));
      return tr.delete(pos, pos + 1);
    });
    expect(removed).toBe('* a\n\noben\nunten\n\n***\nEnde');
    expect(countPhotos(read(note))).toBe(1);
  });

  it('ein Foto wird nie zur Überschrift und steht nie in Liste oder Zitat', () => {
    const { doc, write } = load(`${A}\n\n---\n\nx`);
    const joined = schema.nodes.doc!.create(null, [doc.child(0), schema.nodes.horizontalRule!.create(), doc.lastChild!]);
    expect(outline(read(write(joined)))).toEqual(outline(joined));
    for (const wrong of [`- ${A}`, `- a\n\n  ${A}`, `> ${A}`, `# ${A}`, `${A}\n---`, `Text ${A}`, `${A} ${B}`, `**${A}**`, `| ${A} |\n| --- |`, `[${A}](https://x.de)`, `a\\\n${A}`, `${A}\\\nb`]) {
      expect(loadNote(wrong), wrong).toBeNull();
    }
    expect(loadNote(A.replace(')', ' "Titel")'))).toBeNull();
    expect(loadNote(A.replace('Foto', 'a & b'))).toBeNull();
  });

  it('Anzeigegröße: steht nur beim Foto, alles andere bleibt Zeichen für Zeichen', () => {
    const resize = (width: number | null, side: PhotoSide | null = null) => (tr: Transaction, doc: Node) => {
      let pos = -1;
      doc.forEach((node, offset) => void (node.type.name === 'photo' && pos < 0 && (pos = offset)));
      return tr.setNodeMarkup(pos, undefined, { path: PATH_A, alt: withPhotoLook(String(doc.nodeAt(pos)!.attrs.alt), { width, side }) });
    };
    const note = `* a\n\noben\n${A}\nunten\n\n${B}\n***\n- [x] fertig`;
    const half = A.replace('Foto', 'Foto, 50 Prozent');
    const smaller = edit(note, resize(50));
    // Um das geänderte Foto stehen danach wie überall Leerzeilen
    expect(smaller).toContain(half);
    expect(smaller.replace(half, A).replace(/\n+/g, '\n')).toBe(note.replace(/\n+/g, '\n'));
    // Öffnen allein ändert nichts, auch nicht an der Größe
    expect(load(smaller).write(load(smaller).doc)).toBe(smaller);
    expect(edit(smaller, insert('unten', '!'))).toContain(half);
    expect(edit(smaller, resize(100))).toContain('![Foto, 100 Prozent](');
    const beside = edit(smaller, resize(25, 'links'));
    expect(beside).toContain('![Foto, links, 25 Prozent](');
    expect(load(beside).write(load(beside).doc)).toBe(beside);
    expect(edit(beside, insert('unten', '!'))).toContain('![Foto, links, 25 Prozent](');
    expect(edit(beside, resize(50))).toBe(smaller);
    expect(outline(read(beside))).not.toEqual(outline(read(edit(smaller, resize(25, 'rechts')))));
    expect(edit(smaller, resize(null))).toContain(A);
    expect(outline(read(smaller))).not.toEqual(outline(read(note)));
  });

  it('Vorhandene Fotos in früheren Größen bleiben beim Öffnen und beim Schreiben daneben, wie sie sind', () => {
    for (const alt of ['Foto', 'Foto, 20 Prozent', 'Foto, 25 Prozent', 'Foto, 50 Prozent', 'Foto, 75 Prozent', 'Foto, 85 Prozent', 'Foto, 100 Prozent']) {
      const photo = A.replace('Foto', alt);
      const note = `* a\n\noben\n${photo}\nunten\n- [ ] offen\n- [x] fertig`;
      expect(load(note).write(load(note).doc), alt).toBe(note);
      expect(edit(note, insert('fertig', '!')), alt).toBe(note.replace('fertig', 'fertig!'));
      // Kein Text daneben, solange man es nicht selbst wählt
      expect(photoLook(alt).side, alt).toBeNull();
      expect(hasSidePhoto(note), alt).toBe(false);
    }
  });

  it('Größe und Seite lesen', () => {
    expect(['Foto', 'Foto, 50 Prozent', 'Foto, 100 Prozent', 'Foto, 5 Prozent', 'Foto, 300 Prozent', ''].map((alt) => photoLook(alt).width)).toEqual([null, 50, 100, null, null, null]);
    expect(photoLook('Foto, rechts, 25 Prozent')).toEqual({ label: 'Foto', width: 25, side: 'rechts' });
    // Ältere Fassungen der App ändern nur die Breite: neben einem breiten Foto steht kein Text
    expect(photoLook('Foto, links, 100 Prozent')).toEqual({ label: 'Foto', width: 100, side: null });
    expect(photoLook('Foto, links')).toEqual({ label: 'Foto', width: null, side: null });
    expect(withPhotoLook('Foto, links', { width: 25, side: null })).toBe('Foto, 25 Prozent');
    expect(withPhotoLook('Foto, links, 50 Prozent', { width: 25, side: 'rechts' })).toBe('Foto, rechts, 25 Prozent');
    expect(withPhotoLook('Foto, links, 25 Prozent', { width: 100, side: null })).toBe('Foto, 100 Prozent');
    expect(hasSidePhoto(`a\n\n${A.replace('Foto', 'Foto, links, 25 Prozent')}`)).toBe(true);
    expect(hasSidePhoto('nur Text, links, 25 Prozent')).toBe(false);
    expect(hasSidePhoto(A.replace('Foto', 'Foto, links, 75 Prozent'))).toBe(false);
    expect(isPhotoLine(A.replace('Foto', 'Foto, 50 Prozent'))).toBe(true);
    expect(photoPaths(A.replace('Foto', 'Foto, 50 Prozent'))).toEqual([PATH_A]);
  });

  it('Rücktaste unter einem Foto markiert es zuerst', () => {
    const { doc } = load(`oben\n${A}\nunten`);
    const next = at(doc, 'unten').apply(selectPhotoAbove(at(doc, 'unten'))!);
    expect(paths(next.doc)).toEqual([PATH_A]);
    expect(paths(next.apply(next.tr.deleteSelection()).doc)).toEqual([]);
    expect(selectPhotoAbove(at(doc, 'nten'))).toBeNull();
    expect(selectPhotoAbove(at(doc, 'oben'))).toBeNull();
  });

  it('getippter Text, der wie ein Foto aussieht, bleibt Text', () => {
    expect(paths(read(edit('a', insert('a', A))))).toEqual([]);
    expect(paths(read(edit('a\nb', (tr, doc) => tr.insertText(A, find(doc, 'b'), find(doc, 'b') + 1))))).toEqual([]);
  });
});

describe('Was der Editor nicht darstellen kann, bleibt im einfachen Textfeld', () => {
  it.each(['| a |\n| --- |\n| 1 | versteckt |', '| a |\n| --- |\n| ![b](https://x.de/a.png) |', '![Bild](https://x.de/a.png)', 'Text[^1]\n\n[^1]: Fußnote', '<div>\nHTML\n</div>', '[x]\n\n[x]: https://x.de', '1. [ ] a'])(
    '%j',
    (note) => expect(parseNote(note)).toBeNull(),
  );
});

describe('Zufällige Änderungen', () => {
  /** immer dieselbe Folge, damit ein Fehler wiederholbar ist */
  function random(seed: number) {
    let s = seed;
    return (max: number) => {
      s = (s * 1103515245 + 12345) % 2147483648;
      return Math.floor((s / 2147483648) * max);
    };
  }
  const SNIPPETS = ['x', ' ', '*', '_', '**', '# ', '- ', '1. ', '[ ] ', '`', '~', '<b>', '&amp;', '\\', '|', '---', '===', 'https://x.de/_a_', '👍', '> ', ']', '(', ':', '!', 'Wort'];

  // Ohne eingerückten Code: Danach liest auch die Leseansicht „- 2024. x“ anders als sonst
  const START = NOTES.filter((n) => !n.startsWith('    '));

  // Wie im Editor: Nach jedem Schritt bekommen Tabellen fehlende Zellen und die Kopfzeile zurück
  const plugins = [tableEditing(), new Plugin({ appendTransaction: (_trs, _old, state) => fixHeaders(state) })];

  it('das Gespeicherte bedeutet immer genau das, was im Editor steht', () => {
    // Mehr davon: FUZZ_FROM=1000 FUZZ_COUNT=2000 npx --no-install vitest run src/modules/notes/rich
    const from = Number(import.meta.env.FUZZ_FROM ?? 1);
    const count = Number(import.meta.env.FUZZ_COUNT ?? 300);
    for (let seed = from; seed < from + count; seed++) {
      const next = random(seed);
      const note = [START[next(START.length)], START[next(START.length)]].join('\n\n');
      const parsed = parseNote(note);
      if (!parsed) continue;
      const { doc, write } = load(note);
      let state = EditorState.create({ doc, plugins });
      const steps: string[] = [];
      for (let n = 0; n < 6; n++) {
        const places: number[] = [];
        state.doc.descendants((node, pos) => {
          if (!node.isTextblock) return;
          // nicht mitten in ein Emoji: das kann im Editor niemand
          const text = node.textBetween(0, node.content.size, '', ' ');
          for (let k = 0; k <= node.content.size; k++) if (!/[\uDC00-\uDFFF]/.test(text[k] ?? '')) places.push(pos + 1 + k);
        });
        const at = places[next(places.length)]!;
        const to = places[Math.min(places.length - 1, places.indexOf(at) + next(5))]!;
        const tr = state.tr;
        const kind = next(6);
        try {
          if (kind <= 1) tr.insertText(SNIPPETS[next(SNIPPETS.length)]!, at);
          else if (kind === 2) tr.split(at);
          else if (kind === 3) tr.delete(at, to);
          else if (kind === 4) tr.addMark(at, to, schema.marks[['bold', 'italic', 'strike', 'code', 'underline'][next(5)]!]!.create());
          else if (next(3) === 0) tr.insert(at, schema.nodes.hardBreak!.create());
          else tr.setBlockType(at, at, schema.nodes[next(2) ? 'heading' : 'paragraph']!, null);
          state = state.apply(tr);
          state.doc.check();
        } catch {
          continue;
        }
        steps.push(`${kind}@${at}-${to}`);
        const text = write(state.doc);
        const back = parseNote(text);
        const info = JSON.stringify({ seed, note, steps, text });
        expect(back, info).not.toBeNull();
        const again = schema.nodeFromJSON(back!.doc);
        expect(outline(again, false), info).toEqual(outline(state.doc, false));
        // Mitten im Wort verschränkte Auszeichnungen kann Markdown nicht immer ausdrücken; der Text stimmt trotzdem
        const used = new Set<string>();
        state.doc.descendants((node) => void node.marks.forEach((m) => used.add(m.type.name)));
        if (used.size < 2) expect(outline(again), info).toEqual(outline(state.doc));
      }
    }
  }, 60_000);
});

describe('Links beim Schreiben', () => {
  const cursor = (text: string, where: string, end = '') => {
    const note = load(text);
    const from = where ? find(note.doc, where) : 1;
    return { ...note, state: EditorState.create({ doc: note.doc, selection: TextSelection.create(note.doc, from, from + end.length) }) };
  };
  const link = (text: string, where: string, end: string, href: string, words: string) => {
    const { state, write } = cursor(text, where, end);
    const next = state.apply(setLink(state, linkStart(state), href, words));
    next.doc.check();
    return write(next.doc);
  };

  it('einfügen, der Rest bleibt Zeichen für Zeichen', () => {
    expect(link('* a\n\nReservierung hier, danke', 'hier', 'hier', 'https://beispiel.de/tisch', 'hier')).toBe('* a\n\nReservierung [hier](https://beispiel.de/tisch), danke');
    expect(link('eins **fett** zwei', 'fett', 'fett', 'https://beispiel.de/', 'fett')).toBe('eins [**fett**](https://beispiel.de/) zwei');
    // ohne Text steht die Adresse da, die Leseansicht verlinkt sie selbst
    expect(link('', '', '', 'https://beispiel.de/', '')).toBe('https://beispiel.de/');
    expect(link('| a |\n|-|\n| wort |', 'wort', 'wort', 'https://beispiel.de/', 'zur Seite')).toBe('| a |\n|-|\n| [zur Seite](https://beispiel.de/) |');
  });

  it('am Ende eines Code-Blocks kommt er in eine Zeile darunter', () => {
    const { doc, write } = load('```\nx = 1\n```');
    const state = EditorState.create({ doc, selection: TextSelection.atEnd(doc) });
    expect(write(state.apply(setLink(state, linkStart(state), 'https://beispiel.de/', 'da')).doc)).toBe('```\nx = 1\n```\n\n[da](https://beispiel.de/)');
    const marked = EditorState.create({ doc, selection: TextSelection.create(doc, 1, 2) });
    expect(write(marked.apply(setLink(marked, linkStart(marked), 'https://beispiel.de/', 'x')).doc)).toBe('```\nx = 1\n```\n\n[x](https://beispiel.de/)');
  });

  it('was dasteht, kommt mit denselben Links zurück', () => {
    for (const words of ['[a] * b', 'x_y_z', 'www.andere.de', 'a|b', '`code`', '1. Punkt']) {
      const out = link('vorher X nachher', 'X', 'X', 'https://beispiel.de/a%28b%29?x=1&y=2', words);
      const back = cursor(out, words.slice(0, 1) === '[' ? 'a]' : words);
      const found: string[] = [];
      back.doc.descendants((n) => void n.marks.forEach((m) => m.type.name === 'link' && found.push(`${n.text} ${m.attrs.href.replace(/[()]/g, (c: string) => (c === '(' ? '%28' : '%29'))}`)));
      expect(found).toEqual([`${words} https://beispiel.de/a%28b%29?x=1&y=2`]);
    }
  });

  it('ändern und entfernen, auch bloße Adressen', () => {
    const text = 'Siehe [die Karte](https://beispiel.de/karte) und www.beispiel.de/plan, ja';
    const inLink = cursor(text, 'Karte').state;
    expect(linkAt(inLink)).toMatchObject({ href: 'https://beispiel.de/karte', text: 'die Karte', plain: false });
    expect(linkStart(inLink)).toMatchObject({ href: 'https://beispiel.de/karte', text: 'die Karte' });
    const { write } = cursor(text, 'Karte');
    expect(write(inLink.apply(removeLink(inLink, linkAt(inLink)!)).doc)).toBe('Siehe die Karte und www.beispiel.de/plan, ja');
    const inAddress = cursor(text, 'beispiel.de/plan');
    const found = linkAt(inAddress.state)!;
    expect(found).toMatchObject({ href: 'https://www.beispiel.de/plan', text: 'www.beispiel.de/plan', plain: true });
    expect(inAddress.write(inAddress.state.apply(removeLink(inAddress.state, found)).doc)).toBe('Siehe [die Karte](https://beispiel.de/karte) und , ja');
    // am Rand schreibt man weiter, in Code ist es keiner
    expect(linkAt(cursor(text, 'Siehe').state)).toBeNull();
    expect(linkAt(cursor('`www.beispiel.de`', 'beispiel').state)).toBeNull();
  });
});

describe('Zeichnungen und Aufnahmen', () => {
  const SOUND = PATH_A.replace('.webp', '.m4a');
  const AUDIO = `![Aufnahme, 83 Sekunden](datei:${SOUND})`;
  const DRAWN = asNew(A).replace('Foto', 'Zeichnung');

  it('stehen wie Fotos im Text und kommen unverändert zurück', () => {
    for (const text of [`eins\n\n${AUDIO}\n\nzwei`, `${DRAWN}\n\nText`, `${AUDIO}\n\n${AUDIO.replace('m4a', 'webm')}`]) {
      expect(loadNote(text)).not.toBeNull();
      expect(rewrite(text)).toBe(text);
    }
    expect(countPhotos(read(`${AUDIO}\n\n${DRAWN}`))).toBe(2);
    expect(audioAlt(83.4)).toBe('Aufnahme, 83 Sekunden');
    expect(audioSeconds(audioAlt(300))).toBe(300);
    expect(audioSeconds('Foto')).toBe(0);
    expect(deriveTitle(AUDIO)).toBe('Aufnahme');
    expect(deriveTitle(DRAWN)).toBe('Zeichnung');
    expect(plainText(`a\n\n${AUDIO}`).trim()).toBe('a');
    // Beim Kopieren bleibt nur, was die App selbst vergibt
    expect(cleanAlt(PATH_A, 'Zeichnung, links, 50 Prozent')).toBe('Zeichnung, links, 50 Prozent');
    expect(cleanAlt(PATH_A, 'Urlaub')).toBe('Foto');
    expect(cleanAlt(SOUND, 'Aufnahme, 12 Sekunden')).toBe('Aufnahme, 12 Sekunden');
  });

  it('Zeichnung ersetzt, bemaltes Foto kommt darunter; steht das Bild nicht mehr da, sagt es Bescheid', () => {
    const run = (text: string, over: string, alt: string) => {
      const { doc, write } = load(text);
      const state = EditorState.create({ doc });
      let at = 0;
      doc.forEach((node, offset) => void (node.type.name === 'photo' && (at = offset)));
      const tr = placeDrawing(state, at, over, { path: PATH_B, alt });
      return tr && write(state.apply(tr).doc);
    };
    expect(run(`eins\n\n${DRAWN}\n\nzwei`, PATH_A, 'egal')).toBe(`eins\n\n${DRAWN.replace(PATH_A, PATH_B)}\n\nzwei`);
    expect(run(`eins\n\n${A}\n\nzwei`, PATH_A, 'Bemaltes Foto')).toBe(`eins\n\n${A}\n\n![Bemaltes Foto](datei:${PATH_B})\n\nzwei`);
    expect(run(`eins\n\n${A}`, PATH_B, 'x')).toBeNull();
    // an der gemerkten Stelle (letztes Bild) steht inzwischen ein anderes
    expect(run(`${DRAWN}\n\neins\n\n![Foto](datei:${PATH_B})`, PATH_A, 'egal')).toBe(`${DRAWN.replace(PATH_A, PATH_B)}\n\neins\n\n![Foto](datei:${PATH_B})`);
  });

  it('verschieben tauscht mit dem Baustein daneben, alles andere bleibt Zeichen für Zeichen', () => {
    const { doc, write } = load(`# Titel\n\n* a\n* b\n\n${AUDIO}\n\nEnde *kursiv*`);
    const at = (d: Node) => {
      let pos = -1;
      d.forEach((node, offset) => void (node.type.name === 'photo' && (pos = offset)));
      return pos;
    };
    let state = EditorState.create({ doc });
    const go = (by: -1 | 1) => {
      const tr = movePhoto(state, at(state.doc), by);
      if (!tr) return null;
      state = state.apply(tr);
      state.doc.check();
      return write(state.doc);
    };
    expect(go(1)).toBe(`# Titel\n\n* a\n* b\n\nEnde *kursiv*\n\n${AUDIO}`);
    expect(go(1)).toBeNull();
    let last: string | null = null;
    for (let next = go(-1); next !== null; next = go(-1)) last = next;
    expect(last!.startsWith(AUDIO)).toBe(true);
    expect(last).toContain('* a\n* b');
    expect(last).toContain('Ende *kursiv*');
  });
});
