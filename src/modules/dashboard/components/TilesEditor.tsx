import { Eye, EyeOff } from 'lucide-react';
import { t } from '@/shared/i18n';
import { cn } from '@/shared/lib/utils';
import { homeOrder, mergeOrder, toggleId } from '@/shared/modules/layout';
import { useLayout } from '@/shared/modules/LayoutProvider';
import type { ModuleManifest } from '@/shared/modules/types';
import { ArrangeList, InactiveRow, isSorting, useKeepFocus } from '@/shared/ui/arrange-list';
import { Button } from '@/shared/ui/button';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/shared/ui/sheet';
import { Switch } from '@/shared/ui/switch';

/** Spalten der Kacheln; die Zeilen beim Bearbeiten stehen genauso, damit die Reihenfolge erkennbar bleibt */
export const TILE_GRID = 'sm:grid-cols-2 lg:grid-cols-3';

/** Element der Startseite: Kachel eines Bereichs oder die Zeile mit der Suche */
export type HomeItem = Pick<ModuleManifest, 'id' | 'title' | 'icon' | 'accent'>;

type Props = {
  /** alles auf der Startseite in der eigenen Reihenfolge, auch die ausgeblendeten */
  tiles: HomeItem[];
};

function useTileActions(tiles: HomeItem[]) {
  const { layout, change } = useLayout();
  return {
    shown: tiles.filter((m) => !layout.hiddenTiles.includes(m.id)),
    hidden: tiles.filter((m) => layout.hiddenTiles.includes(m.id)),
    setShown: (id: string, shown: boolean) => change((l) => ({ hiddenTiles: toggleId(l.hiddenTiles, id, !shown) })),
    reorder: (ids: string[]) =>
      change((l) => ({ tileOrder: mergeOrder(homeOrder(l.tileOrder, tiles.map((m) => m.id)), ids) })),
  };
}

/** Tablet und PC: Die Kacheln schrumpfen auf je eine Zeile, Ausgeblendetes steht darunter. */
export function TilesList({ tiles }: Props) {
  const { shown, hidden, setShown, reorder } = useTileActions(tiles);
  const keepFocus = useKeepFocus(shown.length);
  const eye = (m: HomeItem, visible: boolean) => {
    const label = t(visible ? 'home.edit.hide' : 'home.edit.show', { name: t(m.title) });
    return (
      <Button
        variant="ghost"
        size="icon"
        aria-label={label}
        title={label}
        data-area-action={m.id}
        onClick={() => {
          keepFocus(m.id);
          setShown(m.id, !visible);
        }}
      >
        {visible ? <Eye aria-hidden /> : <EyeOff aria-hidden />}
      </Button>
    );
  };
  return (
    <>
      <p className="pb-4 text-muted-foreground">{t('home.edit.hint')}</p>
      {shown.length ? (
        <ArrangeList
          items={shown}
          label={t('home.edit.shown')}
          gridClassName={TILE_GRID}
          onReorder={reorder}
          renderAction={(m) => eye(m, true)}
        />
      ) : (
        <p className="rounded-xl border border-dashed border-input px-4 py-4 text-muted-foreground">
          {t('dashboard.allHidden.title')}
        </p>
      )}
      {hidden.length ? (
        <>
          <h2 className="pt-6 pb-2 font-semibold">{t('home.edit.hidden')}</h2>
          <ul aria-label={t('home.edit.hidden')} className={cn('grid gap-2', TILE_GRID)}>
            {hidden.map((m) => (
              <InactiveRow key={m.id} item={m} action={eye(m, false)} />
            ))}
          </ul>
        </>
      ) : null}
    </>
  );
}

/** Handy: Blatt von unten mit Schaltern. Die Startseite dahinter bleibt sichtbar und ändert sich sofort mit. */
export function TilesSheet({
  tiles,
  open,
  onClose,
  openerRef,
}: Props & {
  open: boolean;
  onClose: () => void;
  /** Knopf, der das Blatt geöffnet hat: bekommt danach den Fokus zurück */
  openerRef: React.RefObject<HTMLButtonElement | null>;
}) {
  const { shown, setShown, reorder } = useTileActions(tiles);
  return (
    <Sheet open={open} onOpenChange={(next) => !next && onClose()}>
      <SheetContent
        side="bottom"
        showCloseButton={false}
        overlayClassName="bg-transparent supports-backdrop-filter:backdrop-blur-none"
        className="max-h-[60dvh] gap-0"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          (event.currentTarget as HTMLElement | null)?.focus();
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          openerRef.current?.focus({ preventScroll: true });
        }}
        onEscapeKeyDown={(event) => isSorting() && event.preventDefault()}
      >
        <SheetHeader className="flex-row items-center justify-between gap-3 py-3">
          <div className="min-w-0">
            <SheetTitle>{t('home.sheet.title')}</SheetTitle>
            <SheetDescription>{t('home.sheet.hint')}</SheetDescription>
          </div>
          <Button onClick={onClose}>{t('common.done')}</Button>
        </SheetHeader>
        <div className="overflow-y-auto overscroll-contain px-4 pb-4">
          <ArrangeList
            items={tiles}
            label={t('home.sheet.title')}
            onReorder={reorder}
            renderAction={(m) => (
              <Switch
                checked={shown.includes(m)}
                onCheckedChange={(on) => setShown(m.id, on)}
                aria-label={t('settings.modules.visible', { name: t(m.title) })}
              />
            )}
          />
        </div>
      </SheetContent>
    </Sheet>
  );
}
