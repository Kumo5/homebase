import { Suspense, useRef, useState } from 'react';
import { ArrowLeft, Plus, Search } from 'lucide-react';
import { Link, useNavigate } from 'react-router';
import { t } from '@/shared/i18n';
import { useLeaveUnsaved } from '@/shared/lib/unsaved';
import { useHistoryOverlay } from '@/shared/lib/useHistoryOverlay';
import { cn } from '@/shared/lib/utils';
import { useHiddenModules } from '@/shared/modules/hiddenModules';
import { useModules } from '@/shared/modules/ModulesContext';
import type { ModuleManifest } from '@/shared/modules/types';
import { SEARCH_PATH } from '@/shared/search/types';
import { useData } from '@/shared/sync/DataProvider';
import { Button } from '@/shared/ui/button';
import { ModuleIcon } from '@/shared/ui/module-icon';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/shared/ui/sheet';

/** Was man über „Neu“ eintragen kann; bei Gästen nichts */
export function useOffers(): ModuleManifest[] {
  const { canWrite } = useData();
  const modules = useModules();
  const { hidden } = useHiddenModules();
  return canWrite ? modules.filter((m) => m.quickAdd && !hidden.has(m.id)).sort((a, b) => a.order - b.order) : [];
}

/** Höchstens vier Knöpfe, um gleich etwas einzutragen; alles Übrige steht im Blatt „Neu“ */
export function QuickButtons({ offers, square, onAdd }: { offers: readonly ModuleManifest[]; /** zwei mal zwei */ square: boolean; onAdd: (area: ModuleManifest, opener: HTMLElement) => void }) {
  return (
    <div className={cn('grid min-h-0 flex-1 gap-1', square ? 'grid-cols-2 grid-rows-2' : 'grid-cols-4')}>
      {[...offers.filter((m) => !m.quickAdd!.onlyInSheet), ...offers.filter((m) => m.quickAdd!.onlyInSheet)].slice(0, 4).map((m) => (
        <button
          key={m.id}
          type="button"
          onClick={(event) => onAdd(m, event.currentTarget)}
          className="flex min-h-16 min-w-0 flex-col items-center justify-center gap-1.5 rounded-xl text-sm leading-5 font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          <ModuleIcon icon={m.icon} accent={m.accent} size="sm" />
          <span className="max-w-full [overflow-wrap:anywhere]">{t(m.quickAdd!.label)}</span>
        </button>
      ))}
    </div>
  );
}

/** Zeile am PC: führt zur Suche, daneben das Plus. Gäste haben nur die Suche, sie können nichts eintragen. */
export function SearchRow() {
  const offers = useOffers();
  const sheet = useHistoryOverlay('quick-add');
  const opener = useRef<HTMLButtonElement>(null);
  return (
    <div className="col-span-full flex gap-2.5 pc:max-w-xl">
      <Link
        to={SEARCH_PATH}
        className="flex h-12 min-w-0 flex-1 items-center gap-2.5 rounded-xl border border-input bg-card px-3.5 text-muted-foreground transition-colors outline-none hover:bg-muted/60 focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        <Search aria-hidden className="size-5 shrink-0" />
        {t('search.placeholder')}
      </Link>
      {offers.length ? (
        <Button ref={opener} size="icon" className="size-12 shrink-0 rounded-xl" aria-label={t('quickAdd.title')} title={t('quickAdd.title')} aria-haspopup="dialog" onClick={sheet.show}>
          <Plus aria-hidden className="size-6" />
        </Button>
      ) : null}
      <QuickAddSheet offers={offers} open={sheet.open && offers.length > 0} onClose={sheet.hide} openerRef={opener} />
    </div>
  );
}

function BackToOffers({ onClick }: { onClick: () => void }) {
  const leave = useLeaveUnsaved();
  return (
    <Button variant="ghost" size="icon" className="-ml-2 text-muted-foreground" aria-label={t('quickAdd.back')} title={t('quickAdd.back')} onClick={() => leave(onClick)}>
      <ArrowLeft aria-hidden />
    </Button>
  );
}

export function QuickAddSheet({
  offers,
  open,
  onClose,
  openerRef,
  first = null,
}: {
  offers: ModuleManifest[];
  open: boolean;
  onClose: () => void;
  openerRef: React.RefObject<HTMLElement | null>;
  /** gleich dieser Bereich statt der Auswahl */
  first?: string | null;
}) {
  const navigate = useNavigate();
  /** '' = zurück zur Auswahl */
  const [chosen, setChosen] = useState<string | null>(null);
  // Beim nächsten Öffnen wieder von vorn beginnen
  if (!open && chosen !== null) setChosen(null);
  const offer = offers.find((m) => m.id === (chosen ?? first))?.quickAdd;
  const direct = offer && 'content' in offer ? offer : null;
  return (
    <Sheet ownStep open={open} onOpenChange={(next) => !next && onClose()}>
      <SheetContent
        side="bottom"
        className="mx-auto max-h-[92dvh] w-full max-w-lg gap-0 overflow-y-auto overscroll-contain outline-none sm:rounded-b-none"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          (event.currentTarget as HTMLElement | null)?.focus();
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          openerRef.current?.focus({ preventScroll: true });
        }}
      >
        <SheetHeader className="min-h-[68px] flex-row items-center gap-1 py-3 pr-14">
          {direct ? (
            <BackToOffers onClick={() => setChosen('')} />
          ) : null}
          <SheetTitle>{t(direct ? direct.title : 'quickAdd.title')}</SheetTitle>
        </SheetHeader>
        <div className="px-4 pb-5">
          {direct ? (
            <>
              <SheetDescription className="pb-4">{t('quickAdd.shopping.hint')}</SheetDescription>
              <Suspense fallback={<div className="h-40" aria-busy="true" />}>
                <direct.content />
              </Suspense>
            </>
          ) : (
            <>
              <SheetDescription className="sr-only">{t('quickAdd.hint')}</SheetDescription>
              <ul className="grid grid-cols-2 gap-2.5">
                {offers.map((m) => (
                  <li key={m.id}>
                    <button
                      type="button"
                      // Ersetzt den Verlaufsschritt des Blatts: „Zurück“ führt danach zur Startseite, nicht zum Blatt
                      onClick={() => ('to' in m.quickAdd! ? void navigate(m.quickAdd.to, { replace: true }) : setChosen(m.id))}
                      className="flex min-h-16 w-full items-center gap-3 rounded-2xl border border-border bg-card px-3.5 text-left font-semibold outline-none hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/50"
                    >
                      <ModuleIcon icon={m.icon} accent={m.accent} size="sm" />
                      {t(m.quickAdd!.label)}
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
