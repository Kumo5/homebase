import { Suspense, type KeyboardEvent, type LazyExoticComponent, type MouseEvent, type ComponentType, type Ref, type RefObject } from 'react';
import { Plus, Search } from 'lucide-react';
import { Link } from 'react-router';
import { t } from '@/shared/i18n';
import { cn } from '@/shared/lib/utils';
import { ADD_ITEM, type PhoneColumns, type PhoneSize } from '@/shared/modules/layout';
import type { ModuleManifest } from '@/shared/modules/types';
import { useData } from '@/shared/sync/DataProvider';
import { RemoveButton } from '@/shared/ui/arranging';
import { ModuleIcon } from '@/shared/ui/module-icon';
import { TodayCard } from './Today';

/** Element der Startseite am Handy: ein Bereich, die Suche, „Heute“ oder „Neu“ */
export type PhoneItem = Pick<ModuleManifest, 'id' | 'title' | 'icon' | 'accent' | 'homeMark'> & {
  path?: string;
  homeWidget?: LazyExoticComponent<ComponentType>;
  hasWidget: boolean;
};

/**
 * Je Anzahl Symbole in einer Reihe: Größe von Symbol, Feld und Schrift. Ein Widget ist zwei Felder hoch und zwei breit, bei fünf Spalten drei,
 * sonst wäre es zu schmal zum Lesen. Alle Maße liegen auf dem 4-px-Raster (docs/DESIGN.md „Luft“).
 */
export const LOOKS: Record<PhoneColumns, { grid: string; widget: string; icon: string; cell: string; box: string; name: string }> = {
  3: { grid: 'grid-cols-3 gap-x-3', widget: 'col-span-2', icon: '72px', cell: '108px', box: 'size-18 rounded-2xl [&>svg]:size-9', name: 'text-base leading-5' },
  4: { grid: 'grid-cols-4 gap-x-3', widget: 'col-span-2', icon: '56px', cell: '92px', box: 'size-14 rounded-2xl', name: 'text-sm leading-5' },
  5: { grid: 'grid-cols-5 gap-x-1', widget: 'col-span-3', icon: '48px', cell: '80px', box: 'size-12 rounded-xl [&>svg]:size-6', name: 'text-xs leading-4' },
};

export const PlusIcon = ({ className }: { className?: string }) => (
  <span aria-hidden className={cn('inline-flex shrink-0 items-center justify-center bg-primary text-primary-foreground [&>svg]:size-7', className)}>
    <Plus strokeWidth={1.9} />
  </span>
);

const focus = 'outline-none focus-visible:ring-3 focus-visible:ring-ring/50';

export function HomeCell({
  item,
  size,
  order,
  editing,
  still,
  marks,
  dragged,
  selected,
  columns,
  now,
  onSelect,
  onHide,
  onOpen,
  openRef,
}: {
  item: PhoneItem;
  size: PhoneSize;
  order: number;
  editing: boolean;
  still: boolean;
  marks: boolean;
  dragged: boolean;
  selected: boolean;
  columns: PhoneColumns;
  now: Date;
  onSelect: () => void;
  onHide: () => void;
  /** „Neu“ öffnet ein Blatt statt einer Seite */
  onOpen?: () => void;
  openRef?: RefObject<HTMLElement | null>;
}) {
  const { householdId } = useData();
  const name = t(item.title);
  const look = LOOKS[columns];
  const wide = size !== 'icon';
  const Mark = item.homeMark;
  const Widget = item.homeWidget;

  /** Immer derselbe Link, auch beim Bearbeiten: Ein neues Element nähme dem Finger beim langen Drücken sein Symbol weg */
  const press = {
    draggable: false,
    role: editing ? 'button' : undefined,
    'aria-pressed': editing ? selected : undefined,
    onClick: (event: MouseEvent) => {
      if (editing) {
        event.preventDefault();
        onSelect();
      } else onOpen?.();
    },
    onKeyDown: (event: KeyboardEvent) => {
      if (!editing || event.key !== ' ') return;
      event.preventDefault();
      onSelect();
    },
  };
  const ring = selected && 'inset-ring-2 inset-ring-primary';

  return (
    <li
      data-area={item.id}
      style={{ order }}
      className={cn('group/cell relative min-w-0', size === 'icon' ? 'min-h-(--cell)' : size === 'widget' ? cn('row-span-2 min-h-[calc(var(--cell)*2+16px)]', look.widget) : 'col-span-full mb-1')}
    >
      {size === 'full' || size === 'compact' ? (
        <div className={cn(dragged && 'opacity-30')}>
          <div inert={still}>
            <TodayCard now={now} compact={size === 'compact'} />
          </div>
          {still ? <button type="button" aria-pressed={selected} aria-label={t('home.tile.choose', { name })} onClick={onSelect} className={cn('absolute inset-0 rounded-2xl', focus, ring)} /> : null}
        </div>
      ) : size === 'bar' ? (
        <Link
          to={item.path!}
          {...press}
          className={cn('flex h-12 items-center gap-3 rounded-2xl border border-input bg-card px-4 text-muted-foreground', focus, ring, dragged && 'opacity-30')}
        >
          <Search aria-hidden className="size-5 shrink-0" />
          {t('search.placeholder')}
        </Link>
      ) : size === 'widget' && Widget ? (
        <Link
          to={item.path!}
          {...press}
          className={cn(
            'absolute inset-0 flex flex-col gap-2 rounded-2xl border border-border bg-card p-4 transition-transform duration-300 group-data-press/cell:scale-[.97]',
            focus,
            ring,
            dragged && 'opacity-30',
          )}
        >
          <span className="flex items-center gap-2 text-sm font-semibold">
            <ModuleIcon icon={item.icon} accent={item.accent} size="sm" className="size-6 rounded-lg [&>svg]:size-3.5" />
            <span className="min-w-0 [overflow-wrap:anywhere]">{name}</span>
          </span>
          <Suspense fallback={null}>
            {/* Je Haushalt neu: Sonst stünde nach dem Wechsel kurz noch der alte Inhalt da */}
            <Widget key={householdId} />
          </Suspense>
        </Link>
      ) : (
        <IconBody item={item} press={press} openRef={openRef} className={cn(focus, selected && 'bg-accent', dragged && 'opacity-30')}>
          <span
            style={{ animationDelay: `${-(order % 3) * 50}ms` }}
            className={cn('transition-transform duration-300 group-data-press/cell:scale-[.94]', editing && !dragged && 'motion-safe:wiggle')}
          >
            {item.id === ADD_ITEM ? <PlusIcon className={look.box} /> : <ModuleIcon icon={item.icon} accent={item.accent} size="lg" className={look.box} />}
          </span>
          <span className={cn('max-w-full font-medium [overflow-wrap:anywhere]', look.name)}>{name}</span>
          {Mark ? (
            <Suspense fallback={null}>
              <Mark key={householdId} show={marks} />
            </Suspense>
          ) : null}
        </IconBody>
      )}
      {editing && !dragged ? (
        <RemoveButton label={t('home.edit.hide', { name })} onClick={onHide} className={wide ? '-top-4 -left-4' : '-top-2.5 left-[calc(50%-var(--icon)/2-22px)]'} />
      ) : null}
    </li>
  );
}

function IconBody({
  item,
  press,
  openRef,
  className,
  children,
}: {
  item: PhoneItem;
  press: object;
  openRef?: RefObject<HTMLElement | null>;
  className: string;
  children: React.ReactNode;
}) {
  const box = cn('relative flex w-full flex-col items-center gap-2 rounded-2xl py-1 text-center', className);
  return item.path ? (
    <Link to={item.path} {...press} className={box}>
      {children}
    </Link>
  ) : (
    <button type="button" aria-haspopup="dialog" ref={openRef as Ref<HTMLButtonElement>} {...press} className={box}>
      {children}
    </button>
  );
}
