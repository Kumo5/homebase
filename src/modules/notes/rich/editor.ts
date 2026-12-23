import { Extension, getSchema, type Editor, type JSONContent } from '@tiptap/react';
import { Fragment, Slice, type Node, type Schema } from '@tiptap/pm/model';
import { Plugin, TextSelection } from '@tiptap/pm/state';
import { NOTE_BODY_MAX } from '../data/tables';
import { PHOTOS_MAX } from '../data/photoText';
import { parseNote, type Parsed } from './parse';
import { continueBelow, countPhotos, selectedPhoto, selectPhotoAbove } from './photo';
import { extensions } from './schema';
import { createWriter, type Writer } from './write';

export type Loaded = { source: string; parsed: Parsed };

let checker: Schema | null = null;

/** null = Der Editor kann diese Notiz nicht vollständig darstellen, sie öffnet im einfachen Textfeld */
export function loadNote(source: string): Loaded | null {
  const parsed = parseNote(source);
  if (!parsed) return null;
  try {
    checker ??= getSchema(extensions);
    checker.nodeFromJSON(parsed.doc).check();
    return { source, parsed };
  } catch {
    return null;
  }
}

/** Eingefügter Text: Markdown wird gleich gestaltet, sonst bleibt jede Zeile eine Zeile */
export function pastedContent(text: string): JSONContent[] {
  const clean = text.replace(/\r\n?/g, '\n');
  const words = (value: string): JSONContent[] => (value ? [{ type: 'text', text: value }] : []);
  const paragraph = (content: JSONContent[]): JSONContent => (content.length ? { type: 'paragraph', content } : { type: 'paragraph' });
  if (!clean.includes('\n')) {
    // Ein Stück Text mitten in einer Zeile: Leerzeichen am Rand gehören dazu
    const [, before = '', inner = '', after = ''] = /^(\s*)(.*?)(\s*)$/.exec(clean) ?? [];
    const content = loadNote(inner)?.parsed.doc.content ?? [paragraph(words(inner))];
    if (content.length > 1 || content[0]!.type !== 'paragraph') return content;
    return [paragraph([...words(before), ...(content[0]!.content ?? []), ...words(after)])];
  }
  const content = loadNote(clean)?.parsed.doc.content;
  // Bloß eingerückter Text wäre für Markdown schon Code
  const indented = content?.some((node) => node.type === 'codeBlock') && !/^\s*(?:```|~~~)/m.test(clean);
  return content && !indented ? content : clean.split('\n').map((line) => paragraph(words(line)));
}

function pasted(text: string, schema: Schema): Slice {
  const content = pastedContent(text);
  const nodes = Fragment.from(content.map((node) => schema.nodeFromJSON(node)));
  const open = (type: string | undefined) => (type === 'paragraph' ? 1 : 0);
  return new Slice(nodes, open(content[0]?.type), open(content.at(-1)?.type));
}

const EXTERNAL = 'noteLoaded';

/**
 * Verbindet den Editor mit dem gespeicherten Text. `writer` entsteht mit der ersten Änderung aus dem Stand davor, damit
 * alles Unberührte genau so bleibt, wie es war. Was nicht mehr in eine Notiz passt, kommt gar nicht erst hinein.
 */
export const NoteText = Extension.create<{ loaded: Loaded | null; onFull: () => void; onManyPhotos: () => void }, { writer: Writer | null; loaded: Loaded | null }>({
  name: 'noteText',
  addOptions: () => ({ loaded: null, onFull: () => undefined, onManyPhotos: () => undefined }),
  addStorage() {
    return { writer: null, loaded: this.options.loaded };
  },
  addKeyboardShortcuts() {
    return {
      Backspace: ({ editor }) => {
        const tr = selectPhotoAbove(editor.state);
        if (tr) editor.view.dispatch(tr);
        return tr !== null;
      },
    };
  },
  addProseMirrorPlugins() {
    const { storage, options } = this;
    return [
      new Plugin({
        filterTransaction(tr, state) {
          if (!tr.docChanged || tr.getMeta(EXTERNAL) || !storage.loaded) return true;
          const photos = countPhotos(tr.doc);
          if (photos > PHOTOS_MAX && photos > countPhotos(state.doc)) {
            options.onManyPhotos();
            return false;
          }
          storage.writer ??= createWriter(storage.loaded.source, storage.loaded.parsed, state.doc);
          const length = storage.writer(tr.doc).length;
          if (length <= NOTE_BODY_MAX || length <= storage.writer(state.doc).length) return true;
          options.onFull();
          return false;
        },
        props: {
          // Ein markiertes Foto verschwindet nicht, nur weil man tippt: Der Text kommt darunter
          handleTextInput(view, _from, _to, text) {
            const photo = selectedPhoto(view.state);
            if (!photo) return false;
            view.dispatch(continueBelow(view.state.tr, photo.to).insertText(text));
            return true;
          },
          clipboardTextParser: (text, _context, _plain, view) => pasted(text, view.state.schema),
        },
      }),
    ];
  },
});

const storageOf = (editor: Editor) => (editor.storage as unknown as { noteText: { writer: Writer | null; loaded: Loaded | null } }).noteText;

/**
 * Steht noch gar nichts da? Nur dann erscheint der Platzhaltertext. Auch eine leere Tabelle, ein Abhak-Punkt, ein Foto
 * oder eine zweite Zeile zählen als Inhalt (Tiptaps isEmpty sieht das anders).
 */
export function isUntouched(doc: Node): boolean {
  const only = doc.childCount === 1 ? doc.firstChild : null;
  return only?.type.name === 'paragraph' && only.content.size === 0;
}

/** Der Text, wie er gespeichert wird. Ohne Änderung ist es genau der geladene. */
export function noteText(editor: Editor): string {
  const { writer, loaded } = storageOf(editor);
  return writer ? writer(editor.state.doc) : loaded!.source;
}

/** Neue Fassung von außen anzeigen; die Schreibstelle bleibt ungefähr, wo sie war */
export function replaceNote(editor: Editor, loaded: Loaded) {
  const { state, schema, view } = editor;
  const doc = schema.nodeFromJSON(loaded.parsed.doc);
  const tr = state.tr.replaceWith(0, state.doc.content.size, doc.content).setMeta(EXTERNAL, true).setMeta('addToHistory', false).setMeta('preventUpdate', true);
  tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(state.selection.from, tr.doc.content.size))));
  view.dispatch(tr);
  const storage = storageOf(editor);
  storage.loaded = loaded;
  storage.writer = null;
}
