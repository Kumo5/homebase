import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { t } from '@/shared/i18n';
import type { WidgetSize } from '@/shared/modules/types';
import { cn } from '@/shared/lib/utils';
import { TileDot, TileLock } from '@/shared/ui/home-tile';

/**
 * Inhalt eines Widgets auf der Startseite von Handy und iPad (docs/DESIGN.md §4). Das Widget ist als Ganzes eine Tippfläche, Rahmen und Kopf zeichnet die
 * Startseite. Hier steht deshalb nichts, was sich einzeln antippen ließe.
 */
export type WidgetItem = {
  key: string;
  text: string;
  /** kleinere Zeile darunter, z. B. wann */
  sub?: string | null;
  /** Text für Bildschirmleser zum Schloss an eigenem Privatem */
  private?: string | false;
  /** Text für Bildschirmleser zum roten Punkt */
  urgent?: string | false;
  /** Punkt vor dem Text in einer selbst gewählten Farbe (Notizen), mit Text für Bildschirmleser */
  dot?: { color: string; label: string } | null;
};

/** So viele werden höchstens gezeichnet, mehr passt in kein Widget (Groß am iPad hat rund 440 px Höhe) */
const DRAWN = 16;
/** Höhe von „+3 weitere“ mit Abstand */
const MORE_PX = 28;
/** Zeilenhöhe der Titel, wie `leading-[22px]` */
const LINE_PX = 22;
/** Mehr Zeilen bekommt ein Titel nie, nur als Sicherung gegen ganze Absätze */
const MAX_LINES = 4;

/** Zeigt nur Einträge, die ganz hineinpassen, statt Text abzuschneiden; der Rest steht als „+3 weitere“ darunter */
export function WidgetList({ items, note, empty }: { items: readonly WidgetItem[]; /** Zeile darüber, z. B. der Name der Liste */ note?: string; empty: string }) {
  const list = useRef<HTMLUListElement>(null);
  const drawn = items.slice(0, DRAWN);
  const [fits, setFits] = useState(DRAWN);
  // Braucht schon der erste Eintrag den ganzen Platz, entfällt „+3 weitere“, statt den Titel zu kürzen
  const [crowded, setCrowded] = useState(false);
  const [lines, setLines] = useState(MAX_LINES);
  useLayoutEffect(() => {
    const root = list.current;
    if (!root) return;
    const measure = () => {
      const rows = [...root.children] as HTMLElement[];
      const sub = rows[0]?.querySelector<HTMLElement>('[data-sub]')?.offsetHeight ?? 0;
      setLines(Math.min(MAX_LINES, Math.max(1, Math.floor((root.clientHeight - sub) / LINE_PX))));
      const within = (row: HTMLElement | undefined, room: number) => !row || row.offsetTop + row.offsetHeight <= room;
      setCrowded(!within(rows[0], root.clientHeight - MORE_PX));
      if (rows.length === items.length && within(rows.at(-1), root.clientHeight)) return setFits(rows.length);
      const first = rows.findIndex((row) => !within(row, root.clientHeight - MORE_PX));
      setFits(Math.max(1, first < 0 ? rows.length : first));
    };
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(root);
    return () => watch.disconnect();
    // `lines`: mit der neuen Zeilenzahl noch einmal messen
  }, [items, lines]);

  if (!items.length) return <WidgetNote>{empty}</WidgetNote>;
  const more = items.length - Math.min(fits, drawn.length);
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      {note ? <p className="line-clamp-2 text-sm text-muted-foreground [overflow-wrap:anywhere]">{note}</p> : null}
      <div className="relative flex min-h-0 flex-1 flex-col">
        <ul ref={list} className="relative flex min-h-0 flex-1 flex-col gap-2 overflow-hidden">
          {drawn.map((item, i) => (
            <li key={item.key} className={i < fits ? 'shrink-0' : 'invisible shrink-0'}>
              <WidgetRow item={item} lines={lines} />
            </li>
          ))}
        </ul>
        {more > 0 && !crowded ? <p className="absolute inset-x-0 bottom-0 text-sm font-medium text-muted-foreground">{t('today.more', { count: more })}</p> : null}
      </div>
    </div>
  );
}

export type WidgetSection = { key: string; title: string } & ({ items: readonly WidgetItem[]; empty: string } | { /** statt einer Liste */ content: ReactNode });

/**
 * Breit und Groß: Abschnitte mit Überschrift, zwei nebeneinander, in Groß bis zu vier. Ein einzelner steht ohne Überschrift in zwei Spalten, ein dritter
 * bekommt die ganze untere Hälfte.
 */
export function WidgetSections({ size, sections }: { size: WidgetSize; sections: readonly WidgetSection[] }) {
  const shown = sections.slice(0, size === 'large' ? 4 : 2);
  const [only] = shown;
  if (only && 'items' in only && shown.length === 1) return <WidgetColumns items={only.items} empty={only.empty} />;
  return (
    <div className={cn('grid min-h-0 flex-1 grid-cols-2 gap-x-4 gap-y-5 pt-1 sm:gap-x-8', shown.length > 2 && 'grid-rows-2')}>
      {shown.map((section, i) => (
        <div key={section.key} className={cn('flex min-h-0 min-w-0 flex-col gap-2', i === 2 && shown.length === 3 && 'col-span-2')}>
          <p className="shrink-0 text-sm font-semibold text-muted-foreground [overflow-wrap:anywhere]">{section.title}</p>
          {'content' in section ? (
            section.content
          ) : i === 2 && shown.length === 3 ? (
            <WidgetColumns items={section.items} empty={section.empty} />
          ) : (
            <WidgetList items={section.items} empty={section.empty} />
          )}
        </div>
      ))}
    </div>
  );
}

/** Eine Liste, erst links hinunter, dann rechts weiter */
export function WidgetColumns({ items, empty }: { items: readonly WidgetItem[]; empty: string }) {
  const list = useRef<HTMLUListElement>(null);
  const drawn = items.slice(0, DRAWN * 2);
  const [fits, setFits] = useState(drawn.length);
  useLayoutEffect(() => {
    const root = list.current;
    const frame = root?.parentElement;
    if (!root || !frame) return;
    const measure = () => {
      const rows = [...root.children] as HTMLElement[];
      const count = (height: number) => {
        root.style.height = `${height}px`;
        // Was unten nicht mehr passt, rutscht in eine dritte Spalte außerhalb
        const box = root.getBoundingClientRect();
        const out = rows.map((row) => row.getBoundingClientRect()).findIndex((row) => row.left >= box.right || row.bottom > box.bottom + 1);
        return out < 0 ? rows.length : out;
      };
      const all = count(frame.clientHeight);
      setFits(all === items.length ? all : Math.max(1, count(frame.clientHeight - MORE_PX)));
    };
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(frame);
    return () => watch.disconnect();
  }, [items]);

  if (!items.length) return <WidgetNote>{empty}</WidgetNote>;
  const more = items.length - Math.min(fits, drawn.length);
  return (
    <div className="relative min-h-0 flex-1 overflow-hidden pt-1">
      <ul ref={list} className="relative columns-2 gap-x-4 sm:gap-x-8 [column-fill:auto]">
        {drawn.map((item, i) => (
          <li key={item.key} className={cn('break-inside-avoid pb-2.5', i >= fits && 'invisible')}>
            <WidgetRow item={item} />
          </li>
        ))}
      </ul>
      {more > 0 ? <p className="absolute inset-x-0 bottom-0 text-sm font-medium text-muted-foreground">{t('today.more', { count: more })}</p> : null}
    </div>
  );
}

function WidgetRow({ item, lines = MAX_LINES }: { item: WidgetItem; lines?: number }) {
  return (
    <>
      <span className="flex items-start gap-2">
        {item.dot ? (
          <>
            <span aria-hidden className="mt-1.5 size-2.5 shrink-0 rounded-full" style={{ backgroundColor: item.dot.color }} />
            <span className="sr-only">{item.dot.label}</span>
          </>
        ) : null}
        <span className="line-clamp-4 min-w-0 flex-1 leading-[22px] [overflow-wrap:anywhere]" style={{ WebkitLineClamp: lines }}>
          {item.text}
        </span>
        {item.private ? (
          <span className="mt-[3px] shrink-0">
            <TileLock label={item.private} />
          </span>
        ) : null}
        {item.urgent ? (
          <span className="mt-1.5 shrink-0">
            <TileDot color="red" label={item.urgent} />
          </span>
        ) : null}
      </span>
      {item.sub ? <span data-sub className="line-clamp-4 text-sm text-muted-foreground tabular-nums">{item.sub}</span> : null}
    </>
  );
}

/** Karten für Breit (zwei) und Groß (vier); wenige werden breiter, statt Lücken zu lassen */
export function WidgetCards<T>({ size, items, itemKey, children }: { size: WidgetSize; items: readonly T[]; itemKey: (item: T) => string; children: (item: T) => ReactNode }) {
  const shown = items.slice(0, size === 'large' ? 4 : 2);
  return (
    <ul className={cn('grid min-h-0 flex-1 gap-4 pt-1', shown.length > 1 && 'grid-cols-2', shown.length > 2 && 'grid-rows-2')}>
      {shown.map((item) => (
        <li key={itemKey(item)} className="flex min-h-0 min-w-0 flex-col gap-2">
          {children(item)}
        </li>
      ))}
    </ul>
  );
}

export const WidgetNote = ({ children }: { children: ReactNode }) => <p className="text-[15px] text-muted-foreground">{children}</p>;
