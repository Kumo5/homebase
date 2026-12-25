import { barAreas, currentBar, currentSide, sideAreas, type Bars } from './layout';
import type { ModuleManifest } from './types';

type NavModule = Pick<ModuleManifest, 'id' | 'nav' | 'order' | 'hideable'>;

export type Navigation<M extends NavModule> = {
  /** fester erster Punkt überall */
  start: M | undefined;
  /** alle Bereiche außer Start: am Handy die Symbole der Startseite, auf iPad/PC das Blatt „Alle Bereiche“ */
  areas: M[];
  /** selbst gewählte Plätze der unteren Leiste (Handy), ohne den festen Punkt „Start“ */
  bar: M[];
  /** selbst gewählte Bereiche der Seitenleiste (iPad/PC), ohne die festen Punkte „Start“, „Alle“ und „Einstellungen“ */
  side: M[];
  /** Einstellungen. Handy: Zahnrad auf der Startseite, iPad/PC: fest unten in der Seitenleiste */
  fromHome: M[];
};

/**
 * Baut die Navigation aus der Modulliste. In den Einstellungen ausgeblendete Module fallen auf diesem Gerät weg
 * (nicht ausblendbare bleiben immer). `layout`: Belegung der beiden Leisten aus dem Konto, je null = Standard.
 */
export function buildNavigation<M extends NavModule>(
  modules: readonly M[],
  hiddenIds: ReadonlySet<string>,
  layout: Bars,
): Navigation<M> {
  const visible = modules.filter((m) => !m.hideable || !hiddenIds.has(m.id));
  const byOrder = (a: M, b: M) => a.order - b.order;
  const of = (nav: M['nav']) => visible.filter((m) => m.nav === nav).sort(byOrder);

  const areas = [...of('primary'), ...of('more')];
  return { start: of('start')[0], areas, bar: barAreas(areas, currentBar(layout, modules)), side: sideAreas(areas, currentSide(layout, modules)), fromHome: of('home') };
}
