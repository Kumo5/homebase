type Win = { screen: { width: number; height: number; orientation?: { type?: string } }; orientation?: unknown };

/** Ab dieser kürzeren Bildschirmseite ist quer Platz genug, z. B. auf einem aufgeklappten Falt-Handy */
const ROOMY_PX = 600;

/**
 * Hält man das Handy quer? Es zählt die Haltung des Geräts, nie die Form des Fensters: Mit offener Tastatur ist das Fenster auch hochkant breiter
 * als hoch.
 */
export function heldSideways(win: Win): boolean {
  const { width, height, orientation } = win.screen;
  if (Math.min(width, height) >= ROOMY_PX) return false;
  if (orientation?.type) return orientation.type.startsWith('landscape');
  // Ältere iPhones
  return Math.abs(Number(win.orientation ?? 0)) === 90;
}
