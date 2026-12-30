import { Component, createContext, memo, useContext, type ReactNode } from 'react';
import Markdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { t } from '@/shared/i18n';
import { Checkbox } from '@/shared/ui/checkbox';
import { isTooComplex, rehypeLinkCards, rehypeUnderline } from '../data/markdown';
import { cn } from '@/shared/lib/utils';
import { hasSidePhoto, isAudioPath, photoFromAddress } from '../data/photoText';
import { NoteAudio } from './AudioPlayer';
import { LinkCard } from './LinkCard';
import { NotePhoto } from './NotePhoto';

/**
 * Zeigt den Markdown-Text einer Notiz. HTML im Text bleibt Text (außer `<u>` zum Unterstreichen), fremde Bilder werden nicht geladen (sie verrieten fremden
 * Servern, wann jemand die Notiz liest), Verweise gehen nur zu Webseiten, E-Mail und Telefon.
 * Wird erst geladen, wenn man eine Notiz öffnet.
 */
const CheckContext = createContext<((offset: number, checked: boolean) => void) | null>(null);
const ItemContext = createContext<{ offset: number; label: string } | null>(null);

type TreeNode = { type: string; value?: string; children?: TreeNode[] };

/** Ein Zeilenumbruch im Text bleibt einer (Markdown machte daraus sonst ein Leerzeichen) */
function remarkLineBreaks() {
  const walk = (node: TreeNode) => {
    node.children = node.children?.flatMap((child) => {
      if (child.type !== 'text' || !child.value?.includes('\n')) {
        walk(child);
        return [child];
      }
      return child.value
        .split('\n')
        .flatMap((value, i) => [...(i ? [{ type: 'break' }] : []), ...(value ? [{ type: 'text', value }] : [])]);
    });
  };
  return walk;
}

/** Text eines Listenpunkts ohne seine Unterpunkte, für die Vorlesefunktion */
function ownText(node: { type?: string; value?: string; tagName?: string; children?: unknown[] }): string {
  if (node.type === 'text') return node.value ?? '';
  if (node.tagName === 'ul' || node.tagName === 'ol') return '';
  return (node.children ?? []).map((c) => ownText(c as Parameters<typeof ownText>[0])).join('');
}

function CheckBox({ checked }: { checked: boolean }) {
  const onCheck = useContext(CheckContext);
  const item = useContext(ItemContext);
  return (
    <Checkbox
      checked={checked}
      disabled={!onCheck || !item}
      onCheckedChange={(next) => item && onCheck?.(item.offset, next === true)}
      aria-label={item?.label || t('notes.format.check')}
      className="absolute top-2.5 left-0 data-checked:border-mod-notes data-checked:bg-mod-notes data-checked:text-on-accent focus-visible:ring-mod-notes/40"
    />
  );
}

const components: Components = {
  // Die Seite hat schon eine h1 (den Titel)
  h1: ({ children }) => <h2>{children}</h2>,
  h2: ({ children }) => <h3>{children}</h3>,
  h3: ({ children }) => <h4>{children}</h4>,
  h4: ({ children }) => <h5>{children}</h5>,
  h5: ({ children }) => <h6>{children}</h6>,
  a: ({ node, href, children, id }) => {
    if (!href) return <span>{children}</span>;
    if (node?.properties.dataCard) return <LinkCard href={href} text={ownText(node)} />;
    if (!href.startsWith('#')) {
      return (
        <a href={href} target="_blank" rel="noopener noreferrer">
          {children}
        </a>
      );
    }
    // Fußnoten: Die Adresse nach # gehört der App, deshalb nur hinscrollen
    return (
      <a
        id={id}
        href={href}
        onClick={(e) => {
          e.preventDefault();
          document.getElementById(decodeURIComponent(href.slice(1)))?.scrollIntoView({ block: 'center' });
        }}
      >
        {children}
      </a>
    );
  },
  img: ({ alt, src }) => {
    const photo = photoFromAddress(src);
    if (photo && isAudioPath(photo)) {
      return (
        <span className="clear-both block max-w-md">
          <NoteAudio path={photo} alt={alt ?? ''} />
        </span>
      );
    }
    if (photo) return <NotePhoto path={photo} alt={alt || t('notes.photo')} />;
    return <span className="text-muted-foreground">[{t('notes.image', { alt: alt || t('notes.image.unnamed') })}]</span>;
  },
  table: ({ children }) => (
    <div className="overflow-x-auto" tabIndex={0}>
      <table className="[&_:is(td,th)]:min-w-26">{children}</table>
    </div>
  ),
  li: ({ node, className, children, id }) => {
    if (!className?.includes('task-list-item')) return <li id={id}>{children}</li>;
    return (
      <ItemContext.Provider value={{ offset: node?.position?.start.offset ?? 0, label: node ? ownText(node).trim() : '' }}>
        <li className="task-list-item">{children}</li>
      </ItemContext.Provider>
    );
  },
  input: ({ checked }) => <CheckBox checked={Boolean(checked)} />,
};

const plugins = [remarkGfm, remarkLineBreaks];
const htmlPlugins = [rehypeUnderline, rehypeLinkCards];
const footnotes = { footnoteLabel: t('notes.footnotes'), footnoteBackLabel: t('notes.footnotes.back') };
const safeUrl = (url: string, key: string) => (/^(?:https?:|mailto:|tel:|#)/i.test(url) || (key === 'src' && photoFromAddress(url)) ? url : '');

const Rendered = memo(function Rendered({ text }: { text: string }) {
  return (
    <Markdown remarkPlugins={plugins} rehypePlugins={htmlPlugins} remarkRehypeOptions={footnotes} components={components} urlTransform={safeUrl}>
      {text}
    </Markdown>
  );
});

const prose = [
  'text-[17px] leading-relaxed [overflow-wrap:anywhere]',
  '[&_h2]:mt-3 [&_h2]:text-[21px] [&_h2]:leading-snug [&_h2]:font-bold [&_h3]:mt-2 [&_h3]:text-[19px] [&_h3]:leading-snug [&_h3]:font-bold',
  '[&_:is(h4,h5,h6)]:mt-1 [&_:is(h4,h5,h6)]:font-bold [&>:first-child]:mt-0',
  '[&_a:not([data-link-card])]:font-medium [&_a:not([data-link-card])]:text-primary [&_a:not([data-link-card])]:underline [&_a:not([data-link-card])]:underline-offset-2',
  '[&_ul]:list-disc [&_ul]:pl-6 [&_ol]:list-decimal [&_ol]:pl-6 [&_li]:py-0.5',
  '[&_.contains-task-list]:list-none [&_.contains-task-list]:pl-0',
  '[&_.task-list-item]:relative [&_.task-list-item]:min-h-11 [&_.task-list-item]:py-2 [&_.task-list-item]:pl-10',
  '[&_blockquote]:border-l-2 [&_blockquote]:border-mod-notes [&_blockquote]:pl-4 [&_blockquote]:text-muted-foreground',
  '[&_code]:rounded [&_code]:bg-muted [&_code]:px-1 [&_code]:py-0.5 [&_code]:text-[15px]',
  '[&_pre]:overflow-x-auto [&_pre]:rounded-lg [&_pre]:bg-muted [&_pre]:p-3 [&_pre_code]:p-0 [&_pre_code]:[overflow-wrap:normal]',
  '[&_hr]:border-border [&_td]:border [&_td]:border-border [&_td]:px-3 [&_td]:py-1.5 [&_th]:border [&_th]:border-border [&_th]:px-3 [&_th]:py-1.5 [&_th]:text-left [&_th]:bg-muted [&_table]:[overflow-wrap:break-word] [&_u]:underline-offset-2',
].join(' ');

/**
 * Nur mit einem Foto neben dem Text: Dafür muss der Text fließen statt gestapelt zu sein. Abstände wie sonst. Zitate, Abhak-Punkte und
 * verschachtelte Listen rücken als Ganzes neben das Foto (sonst ginge die Einrückung verloren), Tabellen und Code beginnen darunter.
 */
const flowing = [
  'flow-root [&>*+*]:mt-3 [&>h2:not(:first-child)]:mt-6 [&>h3:not(:first-child)]:mt-5 [&>:is(h4,h5,h6):not(:first-child)]:mt-4',
  '[&_blockquote]:flow-root [&_.task-list-item]:flow-root [&>:is(ul,ol):not(.contains-task-list):has(ul,ol)]:flow-root [&>:is(pre,hr,.overflow-x-auto)]:clear-both [&>p:has(>[data-note-photo])]:clear-both',
].join(' ');

const plainText = (text: string) => <p className="text-[17px] leading-relaxed [overflow-wrap:anywhere] whitespace-pre-wrap">{text}</p>;

/** Scheitert die Darstellung doch einmal, bleibt der Text lesbar */
class PlainOnError extends Component<{ text: string; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidUpdate(before: { text: string }) {
    if (this.state.failed && before.text !== this.props.text) this.setState({ failed: false });
  }

  render() {
    return this.state.failed ? plainText(this.props.text) : this.props.children;
  }
}

export default function NoteBody({
  text,
  onCheck,
}: {
  text: string;
  /** null = nur lesen; `offset` = Stelle des Listenpunkts im Text */
  onCheck: ((offset: number, checked: boolean) => void) | null;
}): ReactNode {
  if (isTooComplex(text)) return plainText(text);
  return (
    <CheckContext.Provider value={onCheck}>
      <div className="@container">
        <div className={cn(prose, hasSidePhoto(text) ? flowing : 'flex flex-col gap-3')}>
          <PlainOnError text={text}>
            <Rendered text={text} />
          </PlainOnError>
        </div>
      </div>
    </CheckContext.Provider>
  );
}
