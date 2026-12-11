/** Erkennung der Plattform für Installationshinweise. */

export function isStandalone(): boolean {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    // Safari auf iPhone/iPad meldet installierte Web-Apps so:
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

/** iPhone oder iPad (iPadOS gibt sich als Mac mit Touchscreen aus). */
export function isAppleMobile(userAgent: string, maxTouchPoints: number): boolean {
  return /iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1);
}
