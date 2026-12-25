import { useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { Minus, Plus, SlidersHorizontal } from 'lucide-react';
import { t } from '@/shared/i18n';
import { cn } from '@/shared/lib/utils';
import { barAreas, currentBar, currentSide, MAX_BAR_ITEMS, nextBar, nextSide, nowKnown, sideAreas } from '@/shared/modules/layout';
import { useLayout } from '@/shared/modules/LayoutProvider';
import { useModules } from '@/shared/modules/ModulesContext';
import type { ModuleManifest } from '@/shared/modules/types';
import { ArrangeList, InactiveRow, isSorting, useKeepFocus } from '@/shared/ui/arrange-list';
import { Button } from '@/shared/ui/button';
import { ModuleIcon } from '@/shared/ui/module-icon';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/shared/ui/sheet';
import { isInside } from './NavItem';

/**
 * iPad und PC: „Alle“ öffnet dieses Blatt neben der Seitenleiste mit allen Bereichen als Raster, von hier aus lässt sie sich auch anpassen.
 * Handy: nur „Leiste anpassen“, über der unteren Leiste (alle Bereiche stehen dort auf der Startseite). Die Leiste bleibt
 * währenddessen bedienbar.
 */
export function AreasSheet({
  phone,
  open,
  adapt,
  onClose,
  areas,
  shown,
  barRef,
}: {
  phone: boolean;
  open: boolean;
  /** gleich mit „Leiste anpassen“ beginnen (aus den Einstellungen) */
  adapt: boolean;
  onClose: () => void;
  /** alle Bereiche außer Start */
  areas: ModuleManifest[];
  /** was gerade in der Leiste dieses Geräts steht */
  shown: ModuleManifest[];
  barRef: React.RefObject<HTMLElement | null>;
}) {
  const [chosen, setAdapting] = useState(false);
  // Beim nächsten Öffnen wieder mit dem Raster beginnen
  if (!open && chosen) setAdapting(false);
  const direct = adapt || phone;
  const adapting = chosen || direct;

  return (
    <Sheet open={open} onOpenChange={(next) => !next && onClose()}>
      <SheetContent
        side={phone ? 'bottom' : 'left'}
        showCloseButton={!adapting}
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
          barRef.current?.querySelector<HTMLElement>(phone ? 'a' : '[aria-haspopup=dialog]')?.focus({ preventScroll: true });
        }}
        onEscapeKeyDown={(event) => isSorting() && event.preventDefault()}
        onInteractOutside={(event) => {
          // Tipps auf die Leiste erledigt die Leiste selbst
          if (event.target instanceof Node && barRef.current?.contains(event.target)) event.preventDefault();
        }}
      >
        <SheetHeader className="min-h-[68px] flex-row items-center justify-between gap-3 py-3">
          <SheetTitle>{adapting ? t(phone ? 'bar.adapt' : 'settings.start.side') : t('nav.allTitle')}</SheetTitle>
          {adapting ? <Button onClick={() => (direct ? onClose() : setAdapting(false))}>{t('common.done')}</Button> : null}
        </SheetHeader>
        <div className="overflow-y-auto overscroll-contain px-4 pb-4">
          {adapting ? (
            <BarEditor phone={phone} areas={areas} bar={shown} />
          ) : (
            <>
              <SheetDescription className="sr-only">{t('nav.allHint')}</SheetDescription>
              <AreaGrid areas={areas} onClose={onClose} />
              <Button
                variant="ghost"
                className="mx-auto mt-3 flex text-muted-foreground"
                onClick={() => setAdapting(true)}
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

/**
 * Leiste belegen: herausnehmen, hineinlegen, sortieren. Gilt sofort und für das Konto: am Handy die untere Leiste
 * (höchstens vier Bereiche), sonst die Seitenleiste (beliebig viele). Beide sind unabhängig voneinander.
 */
function BarEditor({ phone, areas, bar }: { phone: boolean; areas: ModuleManifest[]; bar: ModuleManifest[] }) {
  const { change } = useLayout();
  const modules = useModules();
  const keepFocus = useKeepFocus(bar);
  const free = areas.filter((m) => !bar.includes(m));
  const max = phone ? MAX_BAR_ITEMS : Infinity;
  const places = max - bar.length;
  const update = (next: (ids: string[]) => string[]) =>
    change((l) => {
      if (phone) {
        const now = currentBar(l, modules);
        return { bar: nextBar(areas, now, next(barAreas(areas, now).map((m) => m.id))), barKnown: nowKnown(l.barKnown, modules) };
      }
      const now = currentSide(l, modules);
      return { side: nextSide(areas, now, next(sideAreas(areas, now).map((m) => m.id))), sideKnown: nowKnown(l.sideKnown, modules) };
    });

  const hint = places === 0 ? t('bar.full', { max: MAX_BAR_ITEMS }) : t('bar.free', { free: places, max: MAX_BAR_ITEMS });

  return (
    <>
      <SheetDescription className="pb-3 text-[15px]">
        {phone ? (
          <>
            {t('bar.fixed')} <span aria-live="polite">{hint}</span>
          </>
        ) : (
          t('bar.fixed.side')
        )}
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
        <p className="rounded-xl border border-dashed border-input px-4 py-4 text-[15px] text-muted-foreground">
          {t(phone ? 'bar.empty' : 'bar.empty.side')}
        </p>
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
                        update((ids) => (ids.length < max && !ids.includes(m.id) ? [...ids, m.id] : ids));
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
