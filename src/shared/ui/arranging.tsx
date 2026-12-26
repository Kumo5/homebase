import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, ChevronRight, Minus, Plus } from 'lucide-react';
import type { ReactNode, RefObject } from 'react';
import { useNavigate } from 'react-router';
import { t } from '@/shared/i18n';
import { cn } from '@/shared/lib/utils';
import type { ModuleManifest } from '@/shared/modules/types';
import { Button } from '@/shared/ui/button';
import { ModuleIcon } from '@/shared/ui/module-icon';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/shared/ui/sheet';
import type { Arrange } from '@/shared/ui/useArrange';

type Item = Pick<ModuleManifest, 'id' | 'title' | 'icon' | 'accent'>;

/** „–“ im Bearbeiten-Modus: 24 px zu sehen, 44 px zu treffen */
export function RemoveButton({ label, onClick, className }: { label: string; onClick: () => void; className?: string }) {
  return (
    <button
      type="button"
      data-no-drag
      onClick={onClick}
      aria-label={label}
      className={cn('absolute z-2 grid size-11 place-items-center rounded-full outline-none focus-visible:ring-3 focus-visible:ring-ring/50', className)}
    >
      <span className="grid size-6 place-items-center rounded-full bg-foreground text-background ring-[2.5px] ring-background">
        <Minus aria-hidden className="size-4" strokeWidth={3} />
      </span>
    </button>
  );
}

/** Verschieben ohne Ziehen: das Angetippte einen Platz vor oder zurück */
export function StepButtons({ arrange, vertical = false }: { arrange: Arrange; vertical?: boolean }) {
  const at = arrange.selected ? arrange.ids.indexOf(arrange.selected) : -1;
  const [Back, On] = vertical ? [ArrowUp, ArrowDown] : [ArrowLeft, ArrowRight];
  return (
    <div data-no-drag className="grid grid-cols-2 gap-2.5">
      <Button variant="outline" aria-disabled={at < 1} className="aria-disabled:opacity-50" onClick={() => arrange.step(-1)}>
        <Back aria-hidden />
        {t(vertical ? 'home.icons.higher' : 'home.icons.before')}
      </Button>
      <Button variant="outline" aria-disabled={at >= arrange.ids.length - 1} className="aria-disabled:opacity-50" onClick={() => arrange.step(1)}>
        {t(vertical ? 'home.icons.lower' : 'home.icons.after')}
        <On aria-hidden />
      </Button>
    </div>
  );
}

/** Feste Stufen zur Auswahl, z. B. Klein | Breit | Groß */
export function StepChoice<V extends string | number>({
  label,
  options,
  value,
  onChange,
  className,
}: {
  label: string;
  options: readonly { value: V; text: string }[];
  value: V;
  onChange: (value: V) => void;
  className?: string;
}) {
  return (
    <div role="group" aria-label={label} data-no-drag className={cn('grid auto-cols-fr grid-flow-col rounded-xl bg-muted p-0.5', className)}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={o.value === value}
          onClick={() => o.value !== value && onChange(o.value)}
          className={cn(
            'min-h-11 min-w-0 rounded-lg text-sm font-semibold transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50',
            o.value === value ? 'bg-card inset-ring-2 inset-ring-primary' : 'text-muted-foreground hover:text-foreground',
          )}
        >
          {o.text}
        </button>
      ))}
    </div>
  );
}

/** Abbild unter dem Finger beim Ziehen von Kacheln und Zeilen */
export function DragChip({ item, ghost }: { item: Item; ghost: RefObject<HTMLDivElement | null> }) {
  return (
    <div ref={ghost} aria-hidden className="pointer-events-none fixed z-50 flex -translate-1/2 items-center gap-3 rounded-2xl border border-border bg-card py-2.5 pr-5 pl-2.5 font-semibold shadow-float">
      <ModuleIcon icon={item.icon} accent={item.accent} size="sm" />
      {t(item.title)}
    </div>
  );
}

/** Blatt von unten im Bearbeiten-Modus; danach geht der Fokus zurück zum Knopf, der es geöffnet hat */
export function ArrangeSheet({
  open,
  onClose,
  title,
  hint,
  opener,
  fallback,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  hint: string;
  opener: RefObject<HTMLButtonElement | null>;
  /** falls es den Knopf nicht mehr gibt */
  fallback: RefObject<HTMLButtonElement | null>;
  children: ReactNode;
}) {
  return (
    <Sheet ownStep open={open} onOpenChange={(next) => !next && onClose()}>
      <SheetContent
        side="bottom"
        className="mx-auto max-h-[80dvh] w-full max-w-lg gap-0 outline-none sm:rounded-b-none"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          (event.currentTarget as HTMLElement | null)?.focus();
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          (opener.current ?? fallback.current)?.focus({ preventScroll: true });
        }}
      >
        <SheetHeader className="pr-14">
          <SheetTitle>{title}</SheetTitle>
          <SheetDescription>{hint}</SheetDescription>
        </SheetHeader>
        <div className="overflow-y-auto overscroll-contain px-4 pb-5">{children}</div>
      </SheetContent>
    </Sheet>
  );
}

const row =
  'flex min-h-14 w-full items-center gap-3 rounded-xl border border-border bg-card px-3 text-left outline-none hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/50';

/** Was sich mit „+“ zurückholen lässt, darunter der Weg zu den auf diesem Gerät ganz abgeschalteten Bereichen */
export function AddList({ items, switchedOff, onAdd, labelOf }: { items: readonly Item[]; switchedOff: readonly Item[]; onAdd: (id: string) => void; labelOf: (name: string) => string }) {
  const navigate = useNavigate();
  return (
    <ul className="grid gap-2">
      {items.map((m) => (
        <li key={m.id}>
          <button type="button" onClick={() => onAdd(m.id)} aria-label={labelOf(t(m.title))} className={row}>
            <ModuleIcon icon={m.icon} accent={m.accent} size="sm" />
            <span className="flex-1 font-semibold">{t(m.title)}</span>
            <Plus aria-hidden className="size-5 text-muted-foreground" />
          </button>
        </li>
      ))}
      {switchedOff.length ? (
        <li>
          <button type="button" onClick={() => void navigate('/einstellungen', { state: { overlay: 'settings-areas' } })} className={row}>
            <span className="min-w-0 flex-1 py-2">
              <span className="block font-semibold">{switchedOff.map((m) => t(m.title)).join(', ')}</span>
              <span className="block text-sm text-muted-foreground">{t('home.icons.off')}</span>
            </span>
            <ChevronRight aria-hidden className="size-5 shrink-0 text-muted-foreground" />
          </button>
        </li>
      ) : null}
    </ul>
  );
}
