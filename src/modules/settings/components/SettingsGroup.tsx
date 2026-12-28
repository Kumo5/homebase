import type { ReactNode } from 'react';
import { ChevronRight, type LucideIcon } from 'lucide-react';
import { useHistoryOverlay } from '@/shared/lib/useHistoryOverlay';
import { useIsApp } from '@/shared/lib/useMediaQuery';
import { cn } from '@/shared/lib/utils';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/shared/ui/sheet';

/** Eine Gruppe der Einstellungen: Überschrift und eigene Karte, darin Zeilen mit Trennlinien (Entwurf A, 2026-12-23) */
export function SettingsGroup({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="mb-8 break-inside-avoid">
      <h2 className="text-[19px] leading-snug font-semibold">{title}</h2>
      {hint ? <p className="text-sm text-muted-foreground">{hint}</p> : null}
      <div className="mt-2 divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">{children}</div>
    </section>
  );
}

type RowProps = {
  icon: LucideIcon;
  title: string;
  text?: ReactNode;
  /** oranger Punkt vor dem Pfeil: Hier ist etwas zu tun (der Text sagt, was) */
  due?: boolean;
  destructive?: boolean;
  /** Knöpfe rechts; die Zeile selbst ist dann nicht antippbar */
  end?: ReactNode;
  onClick?: () => void;
  disabled?: boolean;
};

/** Eine Zeile. Mit `onClick` ist die ganze Zeile ein Knopf mit Pfeil. */
export function SettingsRow({ icon: Icon, title, text, due, destructive, end, onClick, disabled }: RowProps) {
  const inner = (
    <>
      <Icon className={cn('size-5 shrink-0 text-muted-foreground', destructive && 'text-destructive')} aria-hidden />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className={cn('font-medium [overflow-wrap:anywhere]', destructive && 'text-destructive')}>{title}</span>
        {text ? <span className="text-sm text-muted-foreground [overflow-wrap:anywhere]">{text}</span> : null}
      </span>
    </>
  );
  const className = 'flex min-h-14 w-full items-center gap-3 px-4 py-2 text-left';
  if (!onClick) {
    return (
      <div className={className}>
        {inner}
        {end}
      </div>
    );
  }
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={cn(className, 'outline-none hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset disabled:opacity-60')}
    >
      {inner}
      {due ? <span aria-hidden className="size-[11px] shrink-0 rounded-full bg-prio-orange" /> : null}
      <ChevronRight className="size-5 shrink-0 text-muted-foreground" aria-hidden />
    </button>
  );
}

/** Zeile, die ihren Inhalt erst beim Antippen in einem Blatt zeigt. Die Zurück-Taste schließt es. */
export function SettingsSheetRow({ name, hint, children, ...row }: Omit<RowProps, 'onClick' | 'end'> & { name: string; hint?: string; children: ReactNode }) {
  const overlay = useHistoryOverlay(`settings-${name}`);
  const isApp = useIsApp();
  return (
    <>
      <SettingsRow {...row} onClick={overlay.show} />
      <Sheet ownStep open={overlay.open} onOpenChange={(open) => !open && overlay.hide()}>
        <SheetContent
          side={isApp ? 'bottom' : 'right'}
          className="max-h-[88dvh] gap-0 data-[side=bottom]:mx-auto data-[side=bottom]:max-w-lg data-[side=right]:max-h-none data-[side=right]:sm:max-w-md"
          // Nicht gleich in ein Feld springen: Am Handy verdeckte sonst die Tastatur das Blatt
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            (event.currentTarget as HTMLElement | null)?.focus();
          }}
        >
          <SheetHeader className="pr-14">
            <SheetTitle>{row.title}</SheetTitle>
            <SheetDescription className={hint ? undefined : 'sr-only'}>{hint ?? row.title}</SheetDescription>
          </SheetHeader>
          <div className="overflow-y-auto overscroll-contain px-4 pb-5">{children}</div>
        </SheetContent>
      </Sheet>
    </>
  );
}
