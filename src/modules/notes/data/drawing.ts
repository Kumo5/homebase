/** Striche auf der Zeichenfläche. Rückgängig heißt: einen Strich weniger und neu zeichnen. */
export type Tool = 'pen' | 'marker' | 'eraser';
export type Point = { x: number; y: number };
export type Stroke = { tool: Tool; color: string; width: number; points: Point[] };

/** Neues Blatt, 3:4 hochkant */
export const PAPER = { width: 960, height: 1280 } as const;
export const INK = '#1f2620';
const PAPER_COLOR = '#ffffff';

/** Strichbreite für eine Fläche dieser Größe: Auf einem kleinen Foto wäre derselbe Strich sonst viel dicker */
export const strokeWidth = (tool: Tool, size: 0 | 1 | 2, area: { width: number; height: number }): number =>
  [5, 9, 18][size]! * (tool === 'pen' ? 1 : 4) * (Math.min(area.width, area.height) / PAPER.width);

type Pen = Pick<CanvasRenderingContext2D, 'save' | 'restore' | 'beginPath' | 'moveTo' | 'lineTo' | 'quadraticCurveTo' | 'stroke'> & {
  strokeStyle: unknown;
  lineWidth: number;
  lineCap: string;
  lineJoin: string;
  globalAlpha: number;
  globalCompositeOperation: string;
};

/** `paper`: Radieren heißt weiß übermalen. Auf einem Foto nimmt es nur weg, was darüber gezeichnet ist. */
export function drawStroke(ctx: Pen, stroke: Stroke, paper: boolean): void {
  const [first, ...rest] = stroke.points;
  if (!first) return;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.lineWidth = stroke.width;
  ctx.globalAlpha = stroke.tool === 'marker' ? 0.35 : 1;
  ctx.strokeStyle = stroke.tool === 'eraser' ? PAPER_COLOR : stroke.color;
  if (stroke.tool === 'eraser' && !paper) ctx.globalCompositeOperation = 'destination-out';
  ctx.beginPath();
  ctx.moveTo(first.x, first.y);
  // Kurven durch die Mitten zwischen den Punkten, sonst wirkt ein schneller Strich eckig
  rest.slice(0, -1).forEach((point, i) => {
    const next = rest[i + 1]!;
    ctx.quadraticCurveTo(point.x, point.y, (point.x + next.x) / 2, (point.y + next.y) / 2);
  });
  const last = rest.at(-1) ?? first;
  ctx.lineTo(last.x, last.y);
  ctx.stroke();
  ctx.restore();
}

export type Sheet = { strokes: Stroke[]; undone: Stroke[] };
export const addStroke = (sheet: Sheet, stroke: Stroke): Sheet => ({ strokes: [...sheet.strokes, stroke], undone: [] });
export const undo = ({ strokes, undone }: Sheet): Sheet => (strokes.length ? { strokes: strokes.slice(0, -1), undone: [...undone, strokes.at(-1)!] } : { strokes, undone });
export const redo = ({ strokes, undone }: Sheet): Sheet => (undone.length ? { strokes: [...strokes, undone.at(-1)!], undone: undone.slice(0, -1) } : { strokes, undone });
