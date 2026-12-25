import { useId, type ComponentProps, type ReactNode } from 'react';
import { ChevronRight, Lock, type LucideIcon } from 'lucide-react';
import { Link } from 'react-router';
import { t } from '@/shared/i18n';
import { fit } from '@/shared/lib/fit';
import { cn } from '@/shared/lib/utils';
import type { ModuleAccent } from '@/shared/modules/types';
import { ModuleIcon } from '@/shared/ui/module-icon';

/**
 * Kacheln der Startseite auf iPad und PC (docs/DESIGN.md „Startseiten-Kacheln“): alle gleich groß, weil jede aus Kopf, fünf Zeilen
 * und Fuß besteht. Was nicht passt, wird gekürzt: lange Zeilen mit „…“, lange Listen mit „… 3 weitere“.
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
  const titleId = useId();
  const { shown, more: rest } = fit(items, TILE_ROWS - lead.length, keep);
  const head = (
    <>
      <ModuleIcon icon={icon} accent={accent} size="sm" />
      <span id={titleId} className="min-w-0 flex-1 truncate font-semibold">
        {title}
      </span>
    </>
  );
  const moreClass = cn(tileRow, 'w-full text-sm font-semibold text-muted-foreground');
  const moreText = t('tile.more', { count: rest });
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
      <div className="mt-1 h-[calc(13.75rem+5px)] overflow-hidden border-t border-border pt-1">
        {lead}
        {items.length ? (
          <ul aria-label={label}>
            {shown.map((item) => (
              <li key={itemKey(item)}>{children(item)}</li>
            ))}
          </ul>
        ) : lead.length ? null : (
          <p className="px-3 pt-2.5 text-sm text-muted-foreground">{empty}</p>
        )}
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
      </div>
      {/* Auch ohne Knöpfe gleich hoch, damit alle Kacheln gleich groß sind */}
      <div className={cn("mt-1 flex h-[calc(2.75rem+5px)] items-center border-t pt-1", footer ? "border-border" : "border-transparent")}>{footer}</div>
    </section>
  );
}

/** Platzhalter beim Laden, so groß wie eine Kachel (Kopf 48, Zeilen 5 × 44, Fuß 44 und die Abstände) */
export function HomeTileSkeleton() {
  return <div aria-hidden className={cn(frame, 'h-[calc(19.5rem+36px)]')} />;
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
