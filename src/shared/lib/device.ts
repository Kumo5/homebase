/**
 * Handy, iPad/Tablet oder PC? Es entscheidet das Gerät, nicht die Fensterbreite (Wunsch vom 2026-12-26, docs/VISION.md 6.6e): Handy und iPad haben
 * Homescreen und Haus-Symbol, nur der PC Seitenleiste und Kacheln. Ein iPad mit Tastatur oder Maus bleibt ein iPad.
 */
export type Device = 'phone' | 'pad' | 'pc';

type Hints = { userAgent: string; maxTouchPoints: number; /** Das wichtigste Zeigegerät ist der Finger */ coarse: boolean; /** Kürzere Bildschirmseite */ shortSide: number };

/** Mit „Desktop-Website“ tarnt sich auch ein Handy als Computer; das kleinste iPad hat 744 px */
const PAD_PX = 600;

export function deviceOf({ userAgent, maxTouchPoints, coarse, shortSide }: Hints): Device {
  if (/iPhone|iPod/.test(userAgent)) return 'phone';
  // iPadOS gibt sich als Mac aus, aber kein Mac hat einen Touchscreen
  const disguised: Device = shortSide >= PAD_PX ? 'pad' : 'phone';
  if (/iPad/.test(userAgent)) return 'pad';
  if (/Macintosh/.test(userAgent) && maxTouchPoints > 1) return disguised;
  if (/Android/.test(userAgent)) return /Mobile/.test(userAgent) ? 'phone' : 'pad';
  // Android-Tablets verlangen in Chrome meist die Computer-Fassung einer Seite und nennen sich dann nur „Linux“
  if (/Linux/.test(userAgent) && !/CrOS/.test(userAgent) && maxTouchPoints > 1 && coarse) return disguised;
  return 'pc';
}

const own: Device =
  typeof window === 'undefined' || typeof window.matchMedia !== 'function'
    ? 'pc'
    : deviceOf({
        userAgent: navigator.userAgent,
        maxTouchPoints: navigator.maxTouchPoints,
        coarse: window.matchMedia('(pointer: coarse)').matches,
        shortSide: Math.min(window.screen.width, window.screen.height),
      });

/** Ändert sich nicht, solange die App offen ist */
export const device = (): Device => own;

/**
 * Vor dem ersten Zeichnen: `data-touch` schaltet in globals.css die Varianten `app:` und `pc:` um. Hochkant ist nur das Handy festgelegt, iPad und PC
 * bekommen deshalb das Manifest ohne diese Angabe (vite.config.ts).
 */
export function markDevice(): void {
  if (own !== 'pc') document.documentElement.dataset.touch = own;
  if (own === 'phone') return;
  const link = document.querySelector<HTMLLinkElement>('link[rel="manifest"]');
  if (link) link.href = link.href.replace('manifest.webmanifest', 'manifest-frei.webmanifest');
}
