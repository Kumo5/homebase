import { useLocation, useNavigate } from 'react-router';
import { SlidersHorizontal } from 'lucide-react';
import { t } from '@/shared/i18n';
import { cn } from '@/shared/lib/utils';
import type { ModuleManifest } from '@/shared/modules/types';
import { Button } from '@/shared/ui/button';
import { ModuleIcon } from '@/shared/ui/module-icon';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/shared/ui/sheet';
import { isInside } from './NavItem';

/**
 * iPad und PC: „Alle“ öffnet dieses Blatt neben der Seitenleiste mit allen Bereichen als Raster; „Seitenleiste bearbeiten“ führt von hier zum
 * Bearbeiten in der Leiste selbst (SideBar). Die Leiste bleibt währenddessen bedienbar. Am Handy stehen alle Bereiche auf der Startseite.
 */
export function AreasSheet({
  open,
  onClose,
  areas,
  barRef,
}: {
  open: boolean;
  onClose: () => void;
  /** alle Bereiche außer Start */
  areas: ModuleManifest[];
  barRef: React.RefObject<HTMLElement | null>;
}) {
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  return (
    <Sheet ownStep open={open} onOpenChange={(next) => !next && onClose()}>
      <SheetContent
        side="left"
        // Schließt ohne zu gleiten, sonst läge es dabei kurz über der Seitenleiste
        className="gap-0 outline-none data-[side=left]:left-[76px] data-[side=left]:data-closed:slide-out-to-left-0! lg:data-[side=left]:left-64"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          (event.currentTarget as HTMLElement | null)?.focus();
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          barRef.current?.querySelector<HTMLElement>('[data-side-done], [data-side-all]')?.focus({ preventScroll: true });
        }}
        onInteractOutside={(event) => {
          // Tipps auf die Leiste erledigt die Leiste selbst
          if (event.target instanceof Node && barRef.current?.contains(event.target)) event.preventDefault();
        }}
      >
        <SheetHeader className="min-h-[68px] flex-row items-center justify-between gap-3 py-3">
          <SheetTitle>{t('nav.allTitle')}</SheetTitle>
        </SheetHeader>
        <div className="overflow-y-auto overscroll-contain px-4 pb-4">
          <SheetDescription className="sr-only">{t('nav.allHint')}</SheetDescription>
          <AreaGrid areas={areas} onClose={onClose} />
          <Button
            variant="ghost"
            className="mx-auto mt-4 flex text-muted-foreground"
            // Ersetzt den Verlaufsschritt des Blatts: „Fertig“ führt danach zur Seite, nicht zurück zum Blatt
            onClick={() => void navigate({ pathname, search }, { replace: true, state: { overlay: 'side-edit' } })}
          >
            <SlidersHorizontal aria-hidden />
            {t('side.edit')}
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}

function AreaGrid({ areas, onClose }: { areas: ModuleManifest[]; onClose: () => void }) {
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  if (areas.length === 0) return <p className="py-4 text-muted-foreground">{t('nav.allEmpty')}</p>;
  return (
    <ul className="grid grid-cols-3 gap-2">
      {areas.map((m) => {
        const here = isInside(pathname, m.path);
        return (
          <li key={m.id} className="min-w-0">
            <button
              type="button"
              // Ersetzt den Verlaufsschritt des Blatts: „Zurück“ führt danach zur vorigen Seite, nicht zum Blatt
              // Schon genau dort: nur schließen, sonst stünde dieselbe Seite zweimal im Verlauf
              onClick={() => (pathname + search === m.path ? onClose() : void navigate(m.path, { replace: true }))}
              aria-current={here ? 'page' : undefined}
              className={cn(
                'flex min-h-[104px] w-full flex-col items-center gap-2 rounded-2xl px-1 pt-3.5 pb-3 text-[15px] font-semibold outline-none hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/50',
                here && 'bg-muted',
              )}
            >
              <ModuleIcon icon={m.icon} accent={m.accent} size="lg" />
              <span className="max-w-full hyphens-auto [overflow-wrap:anywhere]">{t(m.title)}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
