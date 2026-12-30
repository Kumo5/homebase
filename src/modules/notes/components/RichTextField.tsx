import { useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { EditorContent, useEditor, useEditorState } from '@tiptap/react';
import type { Transaction } from '@tiptap/pm/state';
import { selectClass } from '@/shared/catalog/ItemFields';
import { AppError } from '@/shared/errors/errors';
import { prepareImage } from '@/shared/files/resizeImage';
import type { PreparedFile, PreparedImage } from '@/shared/files/types';
import { t } from '@/shared/i18n';
import { cn } from '@/shared/lib/utils';
import { notify } from '@/shared/ui/notify';
import { showError } from '../data/hooks';
import type { Format } from '../data/markdown';
import { audioAlt, isDrawing, newPhotoAlt, photoLook, PHOTO_MAX_SIDE, PHOTOS_MAX, withPhotoLook } from '../data/photoText';
import { NOTE_BODY_MAX } from '../data/tables';
import { isUntouched, loadNote, noteText, NoteText, replaceNote, type Loaded } from '../rich/editor';
import { linkAt, linkStart, NoteLinks, setLink } from '../rich/link';
import { countPhotos, insertPhotos, placeDrawing } from '../rich/photo';
import { extensions } from '../rich/schema';
import { insertTable, NoteTables, tableAt } from '../rich/table';
import { DrawingDialog } from './DrawingDialog';
import { FormatBar, type Insert } from './FormatBar';
import { LinkBar } from './LinkBar';
import { LinkDialog, type LinkForm } from './LinkDialog';
import { DrawContext, type DrawOn } from './noteFiles';
import { PhotoWithView } from './PhotoView';
import { RecordDialog } from './RecordDialog';
import { TableBar } from './TableBar';
import { PlainTextField, TooLong, type BodyFieldProps } from './PlainTextField';

/**
 * Text einer Notiz schreiben und die Gestaltung gleich sehen. Gespeichert wird weiter Markdown. Öffnen meldet nie eine
 * Änderung, `onChange` kommt erst, wenn man selbst etwas ändert (docs/ARCHITEKTUR.md, Notizen).
 */
export default function RichTextField(props: BodyFieldProps) {
  const { value } = props;
  /** Text, den dieses Feld selbst gemeldet hat; alles andere kommt von außen */
  const own = useRef(value);
  const [loaded, setLoaded] = useState(() => loadNote(value));
  if (own.current !== value) {
    own.current = value;
    setLoaded(loadNote(value));
  }
  const onChange = (next: string) => {
    own.current = next;
    props.onChange(next);
  };
  return loaded ? <Rich {...props} loaded={loaded} onChange={onChange} /> : <PlainTextField {...props} onChange={onChange} />;
}

function Rich({ id, labelId, onChange, autoFocus, onStore, onPreparing, onLatePhoto, ref, loaded }: BodyFieldProps & { loaded: Loaded }) {
  const [full, setFull] = useState(false);
  const report = useRef(onChange);
  report.current = onChange;
  const first = useRef(loaded);
  const all = useMemo(
    () => [
      ...extensions.map((extension) => (extension.name === 'photo' ? PhotoWithView : extension)),
      NoteTables,
      NoteLinks,
      NoteText.configure({ loaded: first.current, onFull: () => setFull(true), onManyPhotos: () => notify.error(t('notes.photo.max')) }),
    ],
    [],
  );
  /** Noch nie in den Text getippt: Dann gehört ein Foto ans Ende und nicht unter die erste Zeile */
  const entered = useRef(autoFocus);
  const camera = useRef<HTMLInputElement>(null);
  const gallery = useRef<HTMLInputElement>(null);
  const [preparing, setPreparing] = useState(false);
  const [sheet, setSheet] = useState<'drawing' | 'audio' | DrawOn | null>(null);
  const [link, setLinkForm] = useState<LinkForm | null>(null);

  const editor = useEditor({
    extensions: all,
    content: first.current.parsed.doc,
    autofocus: autoFocus ? 'end' : false,
    // Copy & Paste: Zeile bleibt Zeile
    coreExtensionOptions: { clipboardTextSerializer: { blockSeparator: '\n' } },
    editorProps: {
      attributes: { id, role: 'textbox', 'aria-multiline': 'true', 'aria-labelledby': labelId, class: cn(selectClass, 'h-auto min-h-56 py-3', prose) },
    },
    onFocus: () => {
      entered.current = true;
    },
    onUpdate: ({ editor: e }) => {
      setFull(false);
      report.current(noteText(e));
    },
  });

  useEffect(() => {
    if (first.current === loaded) return;
    first.current = loaded;
    replaceNote(editor, loaded);
  }, [editor, loaded]);

  useImperativeHandle(ref, () => ({ focus: () => void editor.commands.focus() }), [editor]);

  const active = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      // Vor dem ersten Tippen in den Text ist noch nichts ausgewählt
      heading: e.isFocused && e.isActive('heading'),
      bold: e.isFocused && e.isActive('bold'),
      underline: e.isFocused && e.isActive('underline'),
      list: e.isFocused && e.isActive('listItem') && e.isActive('bulletList'),
      check: e.isFocused && e.isActive('taskItem'),
      table: e.isFocused && tableAt(e.state.selection.$from) !== null,
      code: e.isFocused && (e.isActive('codeBlock') || e.isActive('code')),
      link: e.isFocused ? linkAt(e.state) : null,
      empty: isUntouched(e.state.doc),
    }),
  });

  function format(kind: Format) {
    const chain = editor.chain().focus();
    if (kind === 'bold') chain.toggleBold().run();
    else if (kind === 'underline') chain.toggleUnderline().run();
    else if (kind === 'heading') (editor.isActive('heading') ? chain.setParagraph() : chain.toggleHeading({ level: 2 })).run();
    else if (kind === 'list') chain.toggleBulletList().run();
    else chain.toggleTaskList().run();
  }

  function table() {
    editor.commands.focus();
    if (!tableAt(editor.state.selection.$from)) editor.view.dispatch(insertTable(editor.state));
  }

  function insert(what: Insert) {
    if (what === 'table') return table();
    if (what === 'camera' || what === 'gallery') return (what === 'camera' ? camera : gallery).current?.click();
    if (hasRoom()) setSheet(what);
  }

  /** Vor dem Zeichnen oder Aufnehmen sagen, dass kein Platz mehr ist, nicht danach */
  function hasRoom(): boolean {
    const many = countPhotos(editor.state.doc) >= PHOTOS_MAX;
    // Eine Zeile mit Foto oder Aufnahme braucht rund 200 Zeichen
    const long = [...noteText(editor)].length > NOTE_BODY_MAX - 300;
    if (many || long) notify.error(t(many ? 'notes.photo.max' : 'notes.save.tooLong'));
    return !many && !long;
  }

  const draw = useRef<(on: DrawOn) => void>(undefined);
  draw.current = (on) => {
    // Eine Zeichnung wird ersetzt, dafür ist immer Platz
    if (isDrawing(on.alt) || hasRoom()) setSheet(on);
  };
  const openDrawing = useCallback((on: DrawOn) => draw.current!(on), []);

  function openLink() {
    // Noch nie in den Text getippt: ans Ende, nicht vor das erste Wort
    if (!entered.current) editor.commands.setTextSelection(editor.state.doc.content.size);
    setLinkForm(linkStart(editor.state));
  }

  function saveLink(href: string, text: string) {
    if (!link) return;
    editor.view.dispatch(setLink(editor.state, link, href, text));
    setLinkForm(null);
    entered.current = true;
    editor.commands.focus();
  }

  /** Zeichnung oder Aufnahme ablegen und an die Schreibstelle setzen */
  async function addFile(file: PreparedFile, alt: string) {
    const path = await onStore(file);
    if (editor.isDestroyed) onLatePhoto(path, alt);
    else {
      put(insertPhotos(editor.state, [{ path, alt }], !entered.current));
      entered.current = true;
    }
    setSheet(null);
  }

  /** Eine Zeichnung wird ersetzt. Ein Foto bleibt, das bemalte kommt darunter. */
  async function addDrawing(on: DrawOn, image: PreparedImage) {
    const path = await onStore(image);
    const alt = isDrawing(on.alt) ? on.alt : withPhotoLook(t('notes.painted'), photoLook(on.alt));
    if (editor.isDestroyed) onLatePhoto(path, alt);
    // Hat jemand das Bild inzwischen entfernt oder geändert, kommt die Zeichnung ans Ende
    else put(placeDrawing(editor.state, on.getPos(), on.path, { path, alt }) ?? insertPhotos(editor.state, [{ path, alt }], true));
    setSheet(null);
  }

  /** Nimmt der Text es nicht an (inzwischen voll), bleibt das Fenster mit der Zeichnung oder Aufnahme offen */
  function put(tr: Transaction) {
    const before = editor.state.doc;
    editor.view.dispatch(tr);
    if (editor.state.doc === before) throw new AppError('notes.photo.noRoom');
  }

  /** Bis das Bild im Text steht, warten „Fertig“, Umstellen und Löschen */
  const waitFor = <T,>(work: Promise<T>): Promise<T> => {
    onPreparing(work.then(() => undefined, () => undefined));
    return work;
  };

  function choosePhotos(event: ChangeEvent<HTMLInputElement>) {
    const chosen = [...(event.target.files ?? [])];
    event.target.value = ''; // dieselbe Datei soll erneut wählbar sein
    onPreparing(addPhotos(chosen));
  }

  async function addPhotos(chosen: File[]) {
    const room = PHOTOS_MAX - countPhotos(editor.state.doc);
    if (chosen.length > room) notify.error(t('notes.photo.max'));
    setPreparing(true);
    try {
      for (const file of chosen.slice(0, Math.max(0, room))) {
        const path = await onStore(await prepareImage(file, PHOTO_MAX_SIDE));
        const alt = newPhotoAlt(t('notes.photo'));
        if (editor.isDestroyed) {
          onLatePhoto(path, alt);
          continue;
        }
        editor.view.dispatch(insertPhotos(editor.state, [{ path, alt }], !entered.current));
        entered.current = true;
      }
    } catch (error) {
      showError(error, 'Foto einfügen');
    } finally {
      setPreparing(false);
    }
  }

  /** Bleibt stehen, bis das Blatt ausgeblendet ist */
  const lastOn = useRef<DrawOn | null>(null);
  if (sheet !== null) lastOn.current = typeof sheet === 'object' ? sheet : null;
  const on = lastOn.current;
  return (
    <>
      <FormatBar
        active={active}
        onFormat={format}
        onLink={openLink}
        onInsert={insert}
        busy={preparing}
        tableBar={active.table ? <TableBar editor={editor} /> : null}
        linkBar={active.link ? <LinkBar editor={editor} link={active.link} onEdit={openLink} /> : null}
      />
      {/* Wie bei den Artikelfotos (ImagePicker): Ohne capture bieten manche Handys nur die Galerie an */}
      <input ref={camera} type="file" accept="image/*" capture="environment" className="sr-only" tabIndex={-1} aria-hidden onChange={choosePhotos} />
      <input ref={gallery} type="file" accept="image/*" multiple className="sr-only" tabIndex={-1} aria-hidden onChange={choosePhotos} />
      {preparing ? (
        <p role="status" className="text-sm text-muted-foreground">
          {t('notes.photo.preparing')}
        </p>
      ) : null}
      {/* isolate: Ein angetipptes Foto bleibt beim Rollen unter der Formatleiste */}
      <div className="@container relative isolate">
        <DrawContext.Provider value={openDrawing}>
          <EditorContent editor={editor} />
        </DrawContext.Provider>
        {active.empty ? (
          <p aria-hidden className="pointer-events-none absolute top-3 left-3 text-muted-foreground">
            {t('notes.field.bodyPlaceholder')}
          </p>
        ) : null}
      </div>
      {full ? <TooLong /> : null}
      <DrawingDialog
        open={sheet !== null && sheet !== 'audio'}
        base={on ? { url: on.url, paper: photoLook(on.alt).label === t('notes.drawing') } : undefined}
        replaces={Boolean(on && isDrawing(on.alt))}
        onSave={(image) => waitFor(on ? addDrawing(on, image) : addFile(image, newPhotoAlt(t('notes.drawing'))))}
        onClose={() => setSheet(null)}
      />
      <RecordDialog open={sheet === 'audio'} onInsert={(file, seconds) => waitFor(addFile(file, audioAlt(seconds)))} onClose={() => setSheet(null)} />
      <LinkDialog start={link} onSave={saveLink} onClose={() => setLinkForm(null)} />
    </>
  );
}

/** Wie die Leseansicht (NoteBody), nur mit den Bausteinen des Editors */
const prose = [
  // flow-root: Ein Foto neben dem Text ragt unten nicht aus dem Feld; Tabellen und Code beginnen darunter
  'flow-root leading-relaxed [overflow-wrap:anywhere] whitespace-pre-wrap [&_blockquote]:flow-root [&>:is(ul,ol):not([data-type=taskList]):has(ul,ol)]:flow-root [&>:is(pre,hr,.tableWrapper,.node-photo)]:clear-both',
  '[&_h1]:text-[21px] [&_h1]:leading-snug [&_h1]:font-bold [&_h2]:text-[19px] [&_h2]:leading-snug [&_h2]:font-bold [&_:is(h3,h4,h5,h6)]:font-bold',
  '[&_:is(h1,h2,h3,h4,h5,h6):not(:first-child)]:mt-3 [&_:is(h1,h2,h3,h4,h5,h6)]:mb-1',
  '[&_:is(a,.note-address)]:font-medium [&_:is(a,.note-address)]:text-primary [&_:is(a,.note-address)]:underline [&_:is(a,.note-address)]:underline-offset-2',
  '[&_ul]:list-disc [&_ul]:pl-6 [&_ol]:list-decimal [&_ol]:pl-6 [&_li]:py-0.5 [&>:is(ul,ol)]:my-1.5',
  '[&_ul[data-type=taskList]]:list-none [&_ul[data-type=taskList]]:pl-0',
  '[&_ul[data-type=taskList]>li]:flex [&_ul[data-type=taskList]>li]:items-start [&_ul[data-type=taskList]>li]:py-0',
  '[&_ul[data-type=taskList]>li>label]:-ml-3 [&_ul[data-type=taskList]>li>label]:flex [&_ul[data-type=taskList]>li>label]:size-11 [&_ul[data-type=taskList]>li>label]:shrink-0 [&_ul[data-type=taskList]>li>label]:items-center [&_ul[data-type=taskList]>li>label]:justify-center',
  '[&_ul[data-type=taskList]>li>div]:min-w-0 [&_ul[data-type=taskList]>li>div]:flex-1 [&_ul[data-type=taskList]>li>div]:py-2',
  '[&_input[type=checkbox]]:size-5 [&_input[type=checkbox]]:accent-mod-notes',
  '[&_blockquote]:my-1.5 [&_blockquote]:border-l-2 [&_blockquote]:border-mod-notes [&_blockquote]:pl-4 [&_blockquote]:text-muted-foreground',
  '[&_code]:rounded [&_code]:bg-muted [&_code]:px-1 [&_code]:py-0.5 [&_code]:text-[15px]',
  '[&_pre]:my-1.5 [&_pre]:overflow-x-auto [&_pre]:rounded-lg [&_pre]:bg-muted [&_pre]:p-3 [&_pre_code]:p-0 [&_pre_code]:[overflow-wrap:normal]',
  '[&_hr]:my-3 [&_hr]:border-border [&_u]:underline-offset-2',
  // Tabellen: breite wischt man seitlich; darunter bleibt Platz zum Antippen
  '[&_.tableWrapper]:my-2 [&_.tableWrapper]:overflow-x-auto [&_.tableWrapper]:overscroll-x-contain [&:has(>:is(.tableWrapper,.node-photo):last-child)]:pb-12',
  '[&_table]:border-collapse [&_:is(td,th)]:h-11 [&_:is(td,th)]:border [&_:is(td,th)]:border-border [&_:is(td,th)]:px-3 [&_:is(td,th)]:py-1.5 [&_:is(td,th)]:text-left [&_:is(td,th)]:align-top',
  '[&_table]:[overflow-wrap:break-word] [&_th]:bg-muted [&_th]:font-bold [&_:is(td,th):focus-within]:bg-accent [&_.selectedCell]:bg-accent',
].join(' ');
