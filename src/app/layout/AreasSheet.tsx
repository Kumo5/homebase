import { useLocation, useNavigate } from 'react-router';
import { Minus, Plus, SlidersHorizontal } from 'lucide-react';
import { t } from '@/shared/i18n';
import { cn } from '@/shared/lib/utils';
import { barAreas, currentBar, MAX_BAR_ITEMS, nextBar, nowKnown } from '@/shared/modules/layout';
import { useLayout } from '@/shared/modules/LayoutProvider';
import { useModules } from '@/shared/modules/ModulesContext';
import type { ModuleManifest } from '@/shared/modules/types';
import { ArrangeList, InactiveRow, isSorting, useKeepFocus } from '@/shared/ui/arrange-list';
import { Button } from '@/shared/ui/button';
import { ModuleIcon } from '@/shared/ui/module-icon';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/shared/ui/sheet';
import { isInside } from './NavItem';

/**
 * iPad und PC: „Alle“ öffnet dieses Blatt neben der Seitenleiste mit allen Bereichen als Raster; „Leiste anpassen“ führt von hier zum Bearbeiten
 * in der Leiste selbst (SideBar). Handy: „Leiste anpassen“ über der unteren Leiste (alle Bereiche stehen dort auf der Startseite). Die Leiste
 * bleibt währenddessen bedienbar.
 */
export function AreasSheet({
  phone,
  open,
  onClose,
  areas,
  bar,
  barRef,
}: {
  phone: boolean;
  open: boolean;
  onClose: () => void;
  /** alle Bereiche außer Start */
  areas: ModuleManifest[];
  /** was in der unteren Leiste steht (Handy) */
  bar: ModuleManifest[];
  barRef: React.RefObject<HTMLElement | null>;
}) {
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  return (
    <Sheet open={open} onOpenChange={(next) => !next && onClose()}>
      <SheetContent
        side={phone ? 'bottom' : 'left'}
        showCloseButton={!phone}
        className={cn(
          'gap-0 outline-none',
          phone
            ? 'max-h-[75dvh] data-[side=bottom]:bottom-[calc(69px+env(safe-area-inset-bottom))] data-[side=bottom]:pb-0'
            : // Schließt ohne zu gleiten, sonst läge es dabei kurz über der Seitenleiste
              'data-[side=left]:left-[76px] data-[side=left]:data-closed:slide-out-to-left-0! lg:data-[side=left]:left-64',
        )}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          (event.currentTarget as HTMLElement | null)?.focus();
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          barRef.current?.querySelector<HTMLElement>(phone ? 'a' : '[data-side-done], [data-side-all]')?.focus({ preventScroll: true });
        }}
        onEscapeKeyDown={(event) => isSorting() && event.preventDefault()}
        onInteractOutside={(event) => {
          // Tipps auf die Leiste erledigt die Leiste selbst
          if (event.target instanceof Node && barRef.current?.contains(event.target)) event.preventDefault();
        }}
      >
        <SheetHeader className="min-h-[68px] flex-row items-center justify-between gap-3 py-3">
          <SheetTitle>{t(phone ? 'bar.adapt' : 'nav.allTitle')}</SheetTitle>
          {phone ? <Button onClick={onClose}>{t('common.done')}</Button> : null}
        </SheetHeader>
        <div className="overflow-y-auto overscroll-contain px-4 pb-4">
          {phone ? (
            <BarEditor areas={areas} bar={bar} />
          ) : (
            <>
              <SheetDescription className="sr-only">{t('nav.allHint')}</SheetDescription>
              <AreaGrid areas={areas} onClose={onClose} />
              <Button
                variant="ghost"
                className="mx-auto mt-3 flex text-muted-foreground"
                // Ersetzt den Verlaufsschritt des Blatts: „Fertig“ führt danach zur Seite, nicht zurück zum Blatt
                onClick={() => void navigate({ pathname, search }, { replace: true, state: { overlay: 'side-edit' } })}
              >
                <SlidersHorizontal aria-hidden />
                {t('bar.adapt')}
              </Button>
            </>
          )}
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

/** Untere Leiste am Handy belegen: herausnehmen, hineinlegen, sortieren (höchstens vier Bereiche). Gilt sofort und für das Konto. */
function BarEditor({ areas, bar }: { areas: ModuleManifest[]; bar: ModuleManifest[] }) {
  const { change } = useLayout();
  const modules = useModules();
  const keepFocus = useKeepFocus(bar);
  const free = areas.filter((m) => !bar.includes(m));
  const places = MAX_BAR_ITEMS - bar.length;
  const update = (next: (ids: string[]) => string[]) =>
    change((l) => {
      const now = currentBar(l, modules);
      return { bar: nextBar(areas, now, next(barAreas(areas, now).map((m) => m.id))), barKnown: nowKnown(l.barKnown, modules) };
    });

  const hint = places === 0 ? t('bar.full', { max: MAX_BAR_ITEMS }) : t('bar.free', { free: places, max: MAX_BAR_ITEMS });

  return (
    <>
      <SheetDescription className="pb-3 text-[15px]">
        {t('bar.fixed')} <span aria-live="polite">{hint}</span>
      </SheetDescription>
      {bar.length ? (
        <ArrangeList
          items={bar}
          label={t('bar.inBar')}
          onReorder={(ids) => update(() => ids)}
          renderAction={(m) => (
            <Button
              variant="ghost"
              size="icon"
              aria-label={t('bar.remove', { name: t(m.title) })}
              data-area-action={m.id}
              onClick={() => {
                keepFocus(m.id);
                update((ids) => ids.filter((id) => id !== m.id));
              }}
            >
              <Minus aria-hidden />
            </Button>
          )}
        />
      ) : (
        <p className="rounded-xl border border-dashed border-input px-4 py-4 text-[15px] text-muted-foreground">{t('bar.empty')}</p>
      )}
      {free.length ? (
        <>
          <h3 className="pt-5 pb-2 font-semibold">{t('bar.more')}</h3>
          <ul className="grid gap-2">
            {free.map((m) => (
              <InactiveRow
                key={m.id}
                item={m}
                action={
                  places > 0 ? (
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={t('bar.add', { name: t(m.title) })}
                      data-area-action={m.id}
                      onClick={() => {
                        keepFocus(m.id);
                        update((ids) => (ids.length < MAX_BAR_ITEMS && !ids.includes(m.id) ? [...ids, m.id] : ids));
                      }}
                    >
                      <Plus aria-hidden />
                    </Button>
                  ) : null
                }
              />
            ))}
          </ul>
        </>
      ) : null}
    </>
  );
}
