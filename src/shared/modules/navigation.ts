import { barAreas } from './layout';
import type { ModuleManifest } from './types';

type NavModule = Pick<ModuleManifest, 'id' | 'nav' | 'order' | 'hideable'>;

export type Navigation<M extends NavModule> = {
  /** fester erster Punkt überall */
  start: M | undefined;
  /** alle Bereiche außer Start: Seitenleiste (Tablet/PC) und Blatt „Alle Bereiche“ (Handy) */
  areas: M[];
  /** selbst gewählte Plätze der unteren Leiste (Handy), ohne die festen Punkte „Start“ und „Alle“ */
  bar: M[];
  /** nur über die Startseite erreichbar (Einstellungen, Zahnrad) */
  fromHome: M[];
};

/**
 * Baut die Navigation aus der Modulliste. In den Einstellungen ausgeblendete Module fallen auf diesem Gerät weg
 * (nicht ausblendbare bleiben immer). `bar`: Belegung der Leiste aus dem Konto, null = Standard ('primary').
 */
export function buildNavigation<M extends NavModule>(
  modules: readonly M[],
  hiddenIds: ReadonlySet<string>,
  bar: readonly string[] | null,
): Navigation<M> {
  const visible = modules.filter((m) => !m.hideable || !hiddenIds.has(m.id));
  const byOrder = (a: M, b: M) => a.order - b.order;
  const of = (nav: M['nav']) => visible.filter((m) => m.nav === nav).sort(byOrder);

  const areas = [...of('primary'), ...of('more')];
  return { start: of('start')[0], areas, bar: barAreas(areas, bar), fromHome: of('home') };
}
