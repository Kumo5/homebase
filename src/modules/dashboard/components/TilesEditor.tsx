import { Eye, EyeOff } from 'lucide-react';
import { t } from '@/shared/i18n';
import { cn } from '@/shared/lib/utils';
import { homeOrder, mergeOrder, TODAY_TILE, toggleId, type Layout } from '@/shared/modules/layout';
import { useLayout } from '@/shared/modules/LayoutProvider';
import type { ModuleManifest } from '@/shared/modules/types';
import { ArrangeList, InactiveRow, useKeepFocus } from '@/shared/ui/arrange-list';
import { Button } from '@/shared/ui/button';

/**
 * Spalten der Kacheln: so viele, wie nebeneinander passen, alle gleich breit. Die Zeilen beim Bearbeiten stehen genauso, damit die
 * Reihenfolge erkennbar bleibt.
 */
export const TILE_GRID = 'grid-cols-[repeat(auto-fill,minmax(min(16.5rem,100%),1fr))]';

export const isShown = (layout: Layout, id: string): boolean => (id === TODAY_TILE ? layout.tilesToday : !layout.hiddenTiles.includes(id));

/** Element der Startseite: Kachel eines Bereichs, „Heute“ oder die Zeile mit der Suche */
export type HomeItem = Pick<ModuleManifest, 'id' | 'title' | 'icon' | 'accent'>;

type Props = {
  /** alles auf der Startseite in der eigenen Reihenfolge, auch die ausgeblendeten */
  tiles: HomeItem[];
};

function useTileActions(tiles: HomeItem[]) {
  const { layout, change } = useLayout();
  return {
    shown: tiles.filter((m) => isShown(layout, m.id)),
    hidden: tiles.filter((m) => !isShown(layout, m.id)),
    setShown: (id: string, shown: boolean) => change((l) => (id === TODAY_TILE ? { tilesToday: shown } : { hiddenTiles: toggleId(l.hiddenTiles, id, !shown) })),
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
