/** Rechnen für die Vollbildansicht der Fotos. Alle Stellen sind vom Mittelpunkt der Fläche aus gemessen. */
export type Point = { x: number; y: number };
export type Size = { width: number; height: number };
/** Vergrößerung (1 = ganz im Bild) und Verschiebung in Pixeln */
export type View = Point & { scale: number };

export const WHOLE: View = { scale: 1, x: 0, y: 0 };
export const MAX_SCALE = 8;
/** Doppeltipp */
export const CLOSE_UP = 3;
/** Knöpfe + und − */
export const STEP = 1.5;

/** So groß erscheint das Foto, wenn es ganz in die Fläche passt */
export function fitted(image: Size, area: Size): Size {
  if (!image.width || !image.height) return { width: 0, height: 0 };
  const factor = Math.min(area.width / image.width, area.height / image.height);
  return { width: image.width * factor, height: image.height * factor };
}

const limit = (value: number, max: number) => Math.min(max, Math.max(-max, value)) || 0;

/** Hält das Foto in der Fläche: nie kleiner als ganz, nie über den Rand hinaus geschoben */
export function keepInside(view: View, image: Size, area: Size): View {
  const scale = Math.min(MAX_SCALE, Math.max(1, view.scale));
  const shown = fitted(image, area);
  return {
    scale,
    x: limit(view.x, Math.max(0, (shown.width * scale - area.width) / 2)),
    y: limit(view.y, Math.max(0, (shown.height * scale - area.height) / 2)),
  };
}

/** Vergrößert so, dass die Stelle `at` unter dem Finger bleibt */
export function zoomTo(view: View, scale: number, at: Point): View {
  const next = Math.min(MAX_SCALE, Math.max(1, scale));
  const factor = next / view.scale;
  return { scale: next, x: at.x - (at.x - view.x) * factor, y: at.y - (at.y - view.y) * factor };
}

const middle = (points: readonly Point[]): Point => ({
  x: points.reduce((sum, p) => sum + p.x, 0) / points.length,
  y: points.reduce((sum, p) => sum + p.y, 0) / points.length,
});

export const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

/** Folgt einem Finger (verschieben) oder zweien (vergrößern und verschieben). `start` und `now` nennen dieselben Finger. */
export function follow(view: View, start: readonly Point[], now: readonly Point[]): View {
  if (!start.length || start.length !== now.length) return view;
  const from = middle(start);
  const to = middle(now);
  const spread = start.length > 1 ? distance(now[0]!, now[1]!) / Math.max(1, distance(start[0]!, start[1]!)) : 1;
  const zoomed = zoomTo(view, view.scale * spread, from);
  return { ...zoomed, x: zoomed.x + to.x - from.x, y: zoomed.y + to.y - from.y };
}
