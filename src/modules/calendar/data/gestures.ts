/** Rechnen für Wischen und Zoomen im Kalender (docs/ARCHITEKTUR.md „Gesten im Kalender“) */

/** Am Bildschirmrand liegt die Zurück-Geste von Handy und iPad */
const EDGE_PX = 24;
export const atEdge = (x: number, screenWidth: number) => x < EDGE_PX || x > screenWidth - EDGE_PX;

/** Wohin will der Finger? null = noch nicht zu erkennen */
export function axisOf(dx: number, dy: number): 'x' | 'y' | null {
  if (Math.hypot(dx, dy) < 8) return null;
  return Math.abs(dx) > Math.abs(dy) * 1.2 ? 'x' : 'y';
}

/** Weit oder schnell genug gewischt? Nach links = weiter. `speed` in Pixeln je Millisekunde mit Richtung. */
export function swipeStep(dx: number, speed: number, width: number): 1 | -1 | 0 {
  const flick = Math.abs(dx) >= 30 && Math.abs(speed) >= 0.4 && Math.sign(speed) === Math.sign(dx);
  // Zurückgezogen, bevor man losließ: doch nicht
  const back = Math.abs(speed) >= 0.4 && Math.sign(speed) !== Math.sign(dx);
  if (!flick && (back || Math.abs(dx) < width / 4)) return 0;
  return dx < 0 ? 1 : -1;
}

/** Stufen des Monats: 0 eine Woche, 1 klein (Punkte), 2 mittel, 3 groß */
export const MONTH_LEVELS = [0, 1, 2, 3] as const;
export type MonthLevel = (typeof MONTH_LEVELS)[number];
/** So sah der Monat vor den Stufen aus */
export const defaultMonthLevel = (phone: boolean): MonthLevel => (phone ? 1 : 2);

const limit = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const asLevel = (value: number) => limit(Math.round(value), 0, 3) as MonthLevel;
export const stepMonth = (level: MonthLevel, step: 1 | -1): MonthLevel => asLevel(level + step);
/** Zwei Finger: je anderthalbfachem Abstand eine Stufe */
export const pinchMonth = (start: MonthLevel, factor: number): MonthLevel => asLevel(start + Math.log(factor) / Math.log(1.5));

/** Höhe einer Stunde in der Zeitleiste, in Pixeln */
export const HOUR_SIZES = [32, 40, 48, 64, 88, 120] as const;
export const HOUR_DEFAULT = 48;
const HOUR_MAX = HOUR_SIZES[HOUR_SIZES.length - 1]!;
export const pinchHour = (start: number, factor: number): number => limit(Math.round(start * factor), HOUR_SIZES[0], HOUR_MAX);
/** Nächste Größe für die Knöpfe; am Ende bleibt es dabei */
export const stepHour = (size: number, step: 1 | -1): number =>
  (step > 0 ? HOUR_SIZES.find((s) => s > size) : HOUR_SIZES.findLast((s) => s < size)) ?? size;

/** Rollt nach dem Strecken so, dass die Uhrzeit an der Stelle `y` (ab Oberkante der Stunden im Fenster) dort bleibt */
export const keepTime = (scrollTop: number, y: number, before: number, after: number): number => Math.max(0, ((scrollTop + y) * after) / before - y);

const MONTH_KEY = 'homebase.calendar.month';
const HOUR_KEY = 'homebase.calendar.hour';

function read(key: string): number | null {
  try {
    const stored = localStorage.getItem(key);
    return stored === null || stored === '' ? null : Number(stored);
  } catch {
    return null;
  }
}
function remember(key: string, value: number) {
  try {
    localStorage.setItem(key, String(value));
  } catch {
    // privater Modus: gilt dann nur, solange die Seite offen ist
  }
}

/** Gemerkt je Gerät; null = nie geändert, dann gilt der Startwert */
export function lastMonthLevel(): MonthLevel | null {
  const stored = read(MONTH_KEY);
  return MONTH_LEVELS.find((level) => level === stored) ?? null;
}
export const rememberMonthLevel = (level: MonthLevel) => remember(MONTH_KEY, level);

export function lastHourSize(): number {
  const stored = read(HOUR_KEY);
  return stored !== null && stored >= HOUR_SIZES[0] && stored <= HOUR_MAX ? stored : HOUR_DEFAULT;
}
export const rememberHourSize = (size: number) => remember(HOUR_KEY, size);
