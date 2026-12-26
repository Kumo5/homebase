import { useId, type ComponentProps, type ReactNode } from 'react';
import { ChevronRight, Lock, type LucideIcon } from 'lucide-react';
import { Link } from 'react-router';
import { t } from '@/shared/i18n';
import { fit } from '@/shared/lib/fit';
import { cn } from '@/shared/lib/utils';
import type { ModuleAccent, TileSize } from '@/shared/modules/types';
import { ModuleIcon } from '@/shared/ui/module-icon';

/**
 * Kacheln der Startseite auf iPad und PC (docs/DESIGN.md „Startseiten-Kacheln“): Jede besteht aus Kopf, fünf Zeilen und Fuß; Groß ist genau so
 * hoch wie zwei Kacheln mit dem Abstand dazwischen. Was nicht passt, wird gekürzt: lange Zeilen mit „…“, lange Listen mit „… 3 weitere“.
 */
const TILE_ROWS = 5;

const frame = 'flex min-w-0 flex-col rounded-2xl border border-border bg-card p-2';
const focus = 'focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none';
/** eine Zeile, immer 44 px hoch */
const tileRow = cn('flex h-11 min-w-0 items-center gap-3 rounded-lg px-3 transition-colors hover:bg-muted/60', focus);

type HomeTileProps<T> = {
  title: string;
  icon: LucideIcon;
  accent: ModuleAccent;
  /** wohin die Überschrift führt; ohne Ziel ist sie nur Text */
  to?: string;
  /** Name der Liste für Bildschirmleser */
  label: string;
  items: readonly T[];
  keep?: (item: T) => boolean;
  itemKey: (item: T) => string;
  children: (item: T) => ReactNode;
  /** feste Zeilen über der Liste (Finanzen) */
  lead?: ReactNode[];
  empty: string;
  /** „… 3 weitere“ führt dorthin */
  more: string | (() => void);
  footer?: ReactNode;
};

export function HomeTile<T>({ title, icon, accent, to, label, items, keep, itemKey, children, lead = [], empty, more, footer }: HomeTileProps<T>) {
  return (
    <TileFrame title={title} icon={icon} accent={accent} to={to} footer={footer}>
      {lead}
      {items.length ? (
        <TileList label={label} items={items} max={TILE_ROWS - lead.length} keep={keep} itemKey={itemKey} more={more}>
          {children}
        </TileList>
      ) : lead.length ? null : (
        <TileNote>{empty}</TileNote>
      )}
    </TileFrame>
  );
}

/** Rahmen jeder Kachel mit Kopf und Fuß; was dazwischen steht, füllt fünf Zeilen (Klein, Breit) oder den Platz von zwei Kacheln (Groß) */
export function TileFrame({
  size = 'small',
  title,
  icon,
  accent,
  to,
  footer,
  children,
}: Pick<HomeTileProps<never>, 'title' | 'icon' | 'accent' | 'to' | 'footer'> & { size?: TileSize; children: ReactNode }) {
  const titleId = useId();
  const head = (
    <>
      <ModuleIcon icon={icon} accent={accent} size="sm" />
      <span id={titleId} className="min-w-0 flex-1 truncate font-semibold">
        {title}
      </span>
    </>
  );
  return (
    <section aria-labelledby={titleId} className={frame}>
      {to ? (
        <Link to={to} className={cn(tileRow, 'group h-12')}>
          {head}
          <ChevronRight aria-hidden className="size-5 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
        </Link>
      ) : (
        <div className="flex h-12 min-w-0 items-center gap-3 px-3">{head}</div>
      )}
      <div className={cn('mt-1 overflow-hidden border-t border-border pt-1', size === 'large' ? 'h-[calc(34.25rem+41px)]' : 'h-[calc(13.75rem+5px)]')}>{children}</div>
      {/* Auch ohne Knöpfe gleich hoch, damit alle Kacheln einer Reihe gleich hoch sind */}
      <div className={cn('mt-1 flex h-[calc(2.75rem+5px)] items-center border-t pt-1', footer ? 'border-border' : 'border-transparent')}>{footer}</div>
    </section>
  );
}

/** Liste mit höchstens `max` Zeilen; passt nicht alles, ist die letzte „… 3 weitere“ */
export function TileList<T>({ label, items, max, keep, itemKey, more, compact = false, columns = 1, children }: Pick<HomeTileProps<T>, 'label' | 'items' | 'keep' | 'itemKey' | 'more' | 'children'> & { max: number; /** in schmalen Spalten */ compact?: boolean; columns?: 1 | 2 }) {
  const { shown, more: rest } = fit(items, max, keep);
  const moreClass = cn(tileRow, 'w-full text-sm font-semibold text-muted-foreground', compact && 'px-2');
  const moreText = t('tile.more', { count: rest });
  return (
    <>
      <ul aria-label={label} className={columns === 2 ? 'grid grid-cols-2 gap-x-4' : undefined}>
        {shown.map((item) => (
          <li key={itemKey(item)} className="min-w-0">{children(item)}</li>
        ))}
      </ul>
      {rest ? (
        typeof more === 'string' ? (
          <Link to={more} className={moreClass}>
            {moreText}
          </Link>
        ) : (
          <button type="button" onClick={more} aria-haspopup="dialog" className={cn(moreClass, 'text-left')}>
            {moreText}
          </button>
        )
      ) : null}
    </>
  );
}

/**
 * Abschnitte der Kacheln in Breit und Groß, jeder mit eigener Überschrift: zwei nebeneinander, in Groß bis zu vier. Ein einzelner bekommt die
 * ganze Breite, ein dritter die ganze untere Hälfte; ihre Liste steht dann in zwei Spalten.
 */
export function TileSections({ size, children }: { size: TileSize; children: readonly ((room: TileRoom) => ReactNode)[] }) {
  const shown = children.slice(0, size === 'large' ? 4 : 2);
  const halves = shown.length > 2;
  const rows = size !== 'large' ? TILE_ROWS : halves ? 6 : 12;
  const last = shown.length - 1;
  return (
    <div className={cn('grid h-full', shown.length > 1 && 'grid-cols-2 gap-x-4', halves && 'grid-rows-2 gap-y-2')}>
      {shown.map((section, i) => {
        const alone = i === last && last % 2 === 0;
        return (
          <div key={i} className={cn('min-w-0', alone && last > 0 && 'col-span-2')}>
            {section({ rows: rows - 1, columns: alone ? 2 : 1 })}
          </div>
        );
      })}
    </div>
  );
}

/** Platz für die Liste eines Abschnitts */
export type TileRoom = { rows: number; columns: 1 | 2 };

export function TileSection<T>({
  title,
  dot,
  to,
  room: { rows, columns },
  items,
  itemKey,
  more,
  empty,
  children,
}: Pick<HomeTileProps<T>, 'items' | 'itemKey' | 'children' | 'empty'> & { title: string; dot?: ReactNode; to: string; room: TileRoom; more: string }) {
  const fits = rows * columns;
  return (
    <section aria-label={title}>
      <TileLink to={to} className="text-sm font-semibold text-muted-foreground">
        <span className="min-w-0 truncate">{title}</span>
        {dot}
      </TileLink>
      {items.length ? (
        <TileList label={title} items={items} max={items.length <= fits ? fits : (rows - 1) * columns + 1} columns={columns} itemKey={itemKey} more={more}>
          {children}
        </TileList>
      ) : (
        <TileNote>{empty}</TileNote>
      )}
    </section>
  );
}

/** Karten nebeneinander: Breit bis zu drei, Groß bis zu sechs. Wenige werden breiter, statt Lücken zu lassen. */
export function TileCards<T>({ size, label, items, itemKey, children }: { size: TileSize; label: string; items: readonly T[]; itemKey: (item: T) => string; children: (item: T) => ReactNode }) {
  const shown = items.slice(0, size === 'large' ? 6 : 3);
  const columns = shown.length === 4 ? 2 : Math.min(3, shown.length);
  return (
    <ul
      aria-label={label}
      className={cn('grid h-full gap-3 p-2', ['', 'grid-cols-1', 'grid-cols-2', 'grid-cols-3'][columns], shown.length > columns && 'grid-rows-2')}
    >
      {shown.map((item) => (
        <li key={itemKey(item)} className="min-h-0 min-w-0">
          {children(item)}
        </li>
      ))}
    </ul>
  );
}

/** Eine Karte darin; ist als Ganzes antippbar */
export function TileCard({ className, ...props }: ComponentProps<typeof Link>) {
  return <Link {...props} className={cn('flex h-full flex-col overflow-hidden rounded-xl bg-muted/60 transition-colors hover:bg-muted', focus, className)} />;
}

/** Hinweis statt einer Liste */
export const TileNote = ({ children }: { children: ReactNode }) => <p className="px-3 pt-2.5 text-sm text-muted-foreground">{children}</p>;

/** Platzhalter beim Laden, so groß wie die Kachel (Kopf 48, Zeilen 5 × 44, Fuß 44 und die Abstände) */
export function HomeTileSkeleton({ size = 'small' }: { size?: TileSize }) {
  return <div aria-hidden className={cn(frame, size === 'large' ? 'h-[calc(40rem+72px)]' : 'h-[calc(19.5rem+36px)]')} />;
}

/** Text einer Zeile: eine Zeile, darunter auf Wunsch eine kleinere, beide gekürzt */
export function TileText({ children, sub }: { children: ReactNode; sub?: ReactNode }) {
  return (
    <span className="min-w-0 flex-1">
      <span className={cn('block truncate', sub && 'leading-5')}>{children}</span>
      {sub ? <span className="block truncate text-sm leading-[18px] text-muted-foreground tabular-nums">{sub}</span> : null}
    </span>
  );
}

/** Roter oder oranger Punkt mit Text für Bildschirmleser */
export function TileDot({ color, label }: { color: 'red' | 'orange'; label: string }) {
  return (
    <>
      <span aria-hidden className={cn('size-2.5 shrink-0 rounded-full', color === 'red' ? 'bg-prio-rot' : 'bg-prio-orange')} />
      <span className="sr-only">, {label}</span>
    </>
  );
}

/** Schloss an eigenem Privatem */
export function TileLock({ label }: { label: string }) {
  return (
    <>
      <Lock aria-hidden className="size-4 shrink-0 text-muted-foreground" />
      <span className="sr-only">, {label}</span>
    </>
  );
}

/** Eine Zeile, die etwas öffnet */
export function TileLink({ className, ...props }: ComponentProps<typeof Link>) {
  return <Link {...props} className={cn(tileRow, className)} />;
}

/** Knopf im Fuß der Kachel */
export function TileAction({ className, ...props }: ComponentProps<typeof Link>) {
  return <Link {...props} className={cn(tileRow, 'gap-2 text-sm font-semibold whitespace-nowrap', className)} />;
}
