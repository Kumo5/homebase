import type { ModuleManifest } from './types';

/** Auf dem Handy passen höchstens 4 Bereiche + „Mehr“ in die untere Leiste. */
export const MAX_BOTTOM_ITEMS = 4;

export type Navigation<M extends Pick<ModuleManifest, 'id' | 'nav' | 'order' | 'hideable'>> = {
  /** untere Leiste (Handy), ohne den festen Punkt „Mehr“ */
  bottom: M[];
  /** Inhalt der „Mehr“-Übersicht */
  more: M[];
  /** Seitenleiste (Tablet/PC): alles Sichtbare, Hauptbereiche zuerst */
  sidebar: M[];
};

/**
 * Baut die Navigation aus der Modulliste:
 * - ausgeblendete Module fallen weg (nicht ausblendbare bleiben immer),
 * - 'primary'-Module kommen in die untere Leiste; passen es nicht alle hinein, rutschen die übrigen nach „Mehr“.
 */
export function buildNavigation<M extends Pick<ModuleManifest, 'id' | 'nav' | 'order' | 'hideable'>>(
  modules: readonly M[],
  hiddenIds: ReadonlySet<string>,
): Navigation<M> {
  const visible = modules.filter((m) => !m.hideable || !hiddenIds.has(m.id));
  const byOrder = (a: M, b: M) => a.order - b.order;

  const primary = visible.filter((m) => m.nav === 'primary').sort(byOrder);
  const secondary = visible.filter((m) => m.nav === 'more').sort(byOrder);

  const bottom = primary.slice(0, MAX_BOTTOM_ITEMS);
  const overflow = primary.slice(MAX_BOTTOM_ITEMS);

  return {
    bottom,
    more: [...overflow, ...secondary],
    sidebar: [...primary, ...secondary],
  };
}
