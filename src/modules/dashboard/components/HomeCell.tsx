import { Suspense, useMemo, type KeyboardEvent, type LazyExoticComponent, type MouseEvent, type ComponentType } from 'react';
import { Plus, Search } from 'lucide-react';
import { Link } from 'react-router';
import { t } from '@/shared/i18n';
import { cn } from '@/shared/lib/utils';
import { ADD_ITEM, TODAY_TILE, type PhoneColumns, type PhoneSize } from '@/shared/modules/layout';
import type { ModuleManifest, WidgetProps } from '@/shared/modules/types';
import { useData } from '@/shared/sync/DataProvider';
import { RemoveButton } from '@/shared/ui/arranging';
import { ModuleIcon } from '@/shared/ui/module-icon';
import type { Box } from '../data/places';
import { phoneSpan } from '../data/resize';
import { Grips, SizeTag, Slot } from './Handles';
import { QuickButtons } from './SearchRow';
import { TodayCard } from './Today';

/** Element der Startseite auf Handy und iPad: ein Bereich, die Suche, „Heute“ oder „Neu“ */
export type PhoneItem = Pick<ModuleManifest, 'id' | 'title' | 'icon' | 'accent' | 'homeMark'> & {
  path?: string;
  homeWidget?: LazyExoticComponent<ComponentType<WidgetProps>>;
  hasWidget: boolean;
};

/**
 * Je Anzahl Symbole in einer Reihe: Größe von Symbol, Feld und Schrift. Alle Maße liegen auf dem 4-px-Raster (docs/DESIGN.md „Luft“).
 */
export type Look = { grid: string; icon: string; cell: string; /** Abstand zwischen den Reihen */ gap: string; box: string; name: string };
const PHONE_LOOKS: Record<PhoneColumns, Look> = {
  3: { grid: 'grid-cols-3 gap-x-3', gap: '16px', icon: '72px', cell: '108px', box: 'size-18 rounded-2xl [&>svg]:size-9', name: 'text-base leading-5' },
  4: { grid: 'grid-cols-4 gap-x-3', gap: '16px', icon: '56px', cell: '92px', box: 'size-14 rounded-2xl', name: 'text-sm leading-5' },
  5: { grid: 'grid-cols-5 gap-x-1', gap: '16px', icon: '48px', cell: '80px', box: 'size-12 rounded-xl [&>svg]:size-6', name: 'text-xs leading-4' },
};
/** iPad: große Symbole mit viel Abstand; ab sieben Spalten (quer neun) etwas kleiner */
const PAD_LOOKS: Record<number, Look> = Object.fromEntries(
  [
    ['grid-cols-5', 5],
    ['grid-cols-6', 6],
    ['grid-cols-7', 7],
    ['grid-cols-8', 8],
    ['grid-cols-9', 9],
  ].map(([grid, n]) => [n, { gap: '24px', name: 'text-base leading-5', grid: `${grid} gap-x-5`, icon: '72px', cell: '108px', box: 'size-18 rounded-2xl [&>svg]:size-9' }]),
);
const PAD_TIGHT: Partial<Look> = { name: 'text-sm leading-5', icon: '64px', cell: '100px', box: 'size-16 rounded-2xl [&>svg]:size-8' };

/** `base` = gewählte Zahl hochkant, `shown` = so viele stehen gerade nebeneinander */
export const lookOf = (pad: boolean, base: number, shown: number): Look =>
  pad ? { ...PAD_LOOKS[shown]!, ...(base === 7 ? PAD_TIGHT : {}) } : PHONE_LOOKS[base as PhoneColumns];

export const PlusIcon = ({ className }: { className?: string }) => (
  <span aria-hidden className={cn('inline-flex shrink-0 items-center justify-center bg-primary text-primary-foreground [&>svg]:size-7', className)}>
    <Plus strokeWidth={1.9} />
  </span>
);

/** gibt beim langen Drücken leicht nach */
const pressable = 'transition-transform duration-300 group-data-press/cell:scale-[.97]';
const focus = 'outline-none focus-visible:ring-3 focus-visible:ring-ring/50';

export function HomeCell({
  item,
  size,
  sizes,
  box,
  columns,
  roomy,
  editing,
  still,
  marks,
  dragged,
  pulled,
  selected,
  look,
  now,
  offers,
  onSelect,
  onHide,
  onAdd,
}: {
  item: PhoneItem;
  size: PhoneSize;
  sizes: readonly PhoneSize[];
  box: Box;
  columns: number;
  /** genug Platz wie auf einem iPad */
  roomy: boolean;
  editing: boolean;
  still: boolean;
  marks: boolean;
  dragged: boolean;
  /** Die Größe wird gerade gezogen */
  pulled: boolean;
  selected: boolean;
  look: Look;
  now: Date;
  /** was sich über „Neu“ eintragen lässt */
  offers: readonly ModuleManifest[];
  onSelect: () => void;
  onHide: () => void;
  /** „Neu“: mit Bereich gleich dessen Formular, sonst die Auswahl. `opener` bekommt danach den Fokus zurück */
  onAdd: (area: ModuleManifest | null, opener: HTMLElement) => void;
}) {
  const { householdId } = useData();
  const name = t(item.title);
  const Mark = item.homeMark;
  const Widget = item.homeWidget;
  /** Beim Ziehen wird oft neu gezeichnet; der Inhalt der Widgets nur, wenn sich seine Größe ändert */
  const content = useMemo(
    () =>
      // Je Haushalt neu: Sonst stünde nach dem Wechsel kurz noch der alte Inhalt da
      Widget && (size === 'widget' || size === 'wide' || size === 'large') ? <Widget key={householdId} size={size} /> : null,
    [Widget, size, householdId],
  );

  /** Immer derselbe Link, auch beim Bearbeiten: Ein neues Element nähme dem Finger beim langen Drücken sein Symbol weg */
  const press = {
    draggable: false,
    role: editing ? 'button' : undefined,
    'aria-pressed': editing ? selected : undefined,
    onClick: (event: MouseEvent<HTMLElement>) => {
      if (editing) {
        event.preventDefault();
        onSelect();
      } else if (item.id === ADD_ITEM) onAdd(null, event.currentTarget);
    },
    onKeyDown: (event: KeyboardEvent) => {
      if (!editing || event.key !== ' ') return;
      event.preventDefault();
      onSelect();
    },
  };
  const ring = selected && 'inset-ring-2 inset-ring-primary';
  const lifted = dragged && 'shadow-float';
  const card = `rounded-2xl border border-border bg-card ${pressable}`;
  const quick = <QuickButtons offers={offers} square={size === 'widget'} onAdd={onAdd} />;
  /** Darin gibt es mehrere Tippflächen: Beim Bearbeiten liegt eine einzige darüber */
  const several =
    item.id === TODAY_TILE ? (
      <TodayCard now={now} size={size === 'compact' || size === 'large' ? size : 'full'} columns={roomy} />
    ) : item.id === ADD_ITEM && size !== 'icon' ? (
      <section aria-label={name} className={cn(card, 'flex h-full flex-col justify-center p-2')}>
        {quick}
      </section>
    ) : size === 'tall' ? (
      <section aria-label={name} className={cn(card, 'flex h-full flex-col justify-between gap-2 p-3')}>
        <Link to={item.path!} draggable={false} className={cn('flex h-12 shrink-0 items-center gap-3 rounded-xl bg-muted px-4 text-muted-foreground', focus)}>
          <Search aria-hidden className="size-5 shrink-0" />
          {t('search.placeholder')}
        </Link>
        {quick}
      </section>
    ) : null;

  return (
    <li
      data-area={item.id}
      style={{ gridArea: `${box.r + 1} / ${box.c + 1} / span ${box.h} / span ${box.w}` }}
      className={cn('group/cell relative min-w-0', (dragged || pulled) && 'z-20')}
    >
      {/* Dieses Kind folgt beim Ziehen dem Finger, das Feld selbst zeigt den Platz */}
      <div className={cn('relative h-full', dragged && 'z-1 opacity-90')}>
        {several ? (
          <>
            <div inert={still} className={cn('h-full rounded-2xl', lifted)}>
              {several}
            </div>
            {still ? <button type="button" aria-pressed={selected} aria-label={t('home.tile.choose', { name })} onClick={onSelect} className={cn('absolute inset-0 rounded-2xl', focus, ring)} /> : null}
          </>
        ) : size === 'bar' || size === 'half' ? (
          <div className="flex h-full items-center">
            <Link
              to={item.path!}
              {...press}
              className={cn('flex h-12 w-full min-w-0 items-center gap-3 rounded-2xl border border-input bg-card px-4 text-muted-foreground', focus, ring, lifted)}
            >
              <Search aria-hidden className="size-5 shrink-0" />
              {t(size === 'half' ? 'search.title' : 'search.placeholder')}
            </Link>
          </div>
        ) : content ? (
          <Link to={item.path!} {...press} className={cn('absolute inset-0 flex flex-col gap-2 rounded-2xl border border-border bg-card p-4', pressable, focus, ring, lifted)}>
            <span className="flex items-center gap-2 text-sm font-semibold">
              <ModuleIcon icon={item.icon} accent={item.accent} size="sm" className="size-6 rounded-lg [&>svg]:size-3.5" />
              <span className="min-w-0 [overflow-wrap:anywhere]">{name}</span>
            </span>
            <Suspense fallback={null}>{content}</Suspense>
          </Link>
        ) : (
          <IconBody item={item} press={press} className={cn(focus, selected && 'bg-accent')}>
            <span
              style={{ animationDelay: `${-(box.c % 3) * 50}ms` }}
              className={cn('rounded-2xl transition-transform duration-300 group-data-press/cell:scale-[.94]', editing && !dragged && 'motion-safe:wiggle', dragged && 'scale-110 shadow-float')}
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
      </div>
      {dragged ? <Slot /> : null}
      {pulled ? <SizeTag>{t(`home.size.${size}`)}</SizeTag> : null}
      {editing && selected && !dragged ? <Grips box={box} columns={columns} spans={sizes.map((s) => phoneSpan(s, columns, roomy))} /> : null}
      {editing && !dragged && !pulled ? (
        <RemoveButton label={t('home.edit.hide', { name })} onClick={onHide} className={size === 'icon' ? '-top-2.5 left-[calc(50%-var(--icon)/2-22px)]' : '-top-4 -left-4'} />
      ) : null}
    </li>
  );
}

function IconBody({
  item,
  press,
  className,
  children,
}: {
  item: PhoneItem;
  press: object;
  className: string;
  children: React.ReactNode;
}) {
  const box = cn('relative flex w-full flex-col items-center gap-2 rounded-2xl py-1 text-center', className);
  return item.path ? (
    <Link to={item.path} {...press} className={box}>
      {children}
    </Link>
  ) : (
    <button type="button" aria-haspopup="dialog" {...press} className={box}>
      {children}
    </button>
  );
}
