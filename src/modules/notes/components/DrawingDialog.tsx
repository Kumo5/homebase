import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from 'react';
import { Eraser, Highlighter, PenLine, Redo2, Undo2, type LucideIcon } from 'lucide-react';
import { IMAGE_MAX_BYTES, prepareImage } from '@/shared/files/resizeImage';
import type { PreparedImage } from '@/shared/files/types';
import { AppError } from '@/shared/errors/errors';
import { t, type TextKey } from '@/shared/i18n';
import { useUnsaved } from '@/shared/lib/unsaved';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/shared/ui/dialog';
import { NOTE_COLORS } from '../data/colors';
import { addStroke, drawStroke, INK, PAPER, redo, strokeWidth, undo, type Point, type Sheet, type Stroke, type Tool } from '../data/drawing';
import { showError } from '../data/hooks';
import { PHOTO_MAX_SIDE } from '../data/photoText';

const TOOLS: { tool: Tool; icon: LucideIcon; label: TextKey }[] = [
  { tool: 'pen', icon: PenLine, label: 'notes.draw.pen' },
  { tool: 'marker', icon: Highlighter, label: 'notes.draw.marker' },
  { tool: 'eraser', icon: Eraser, label: 'notes.draw.eraser' },
];
const INKS: { color: string; label: TextKey }[] = [
  { color: INK, label: 'notes.draw.black' },
  { color: NOTE_COLORS.rot, label: 'notes.color.rot' },
  { color: NOTE_COLORS.gelb, label: 'notes.color.gelb' },
  { color: NOTE_COLORS.gruen, label: 'notes.color.gruen' },
  { color: NOTE_COLORS.blau, label: 'notes.color.blau' },
  { color: NOTE_COLORS.lila, label: 'notes.color.lila' },
];

/** Was darunter liegt: `paper` eine frühere Zeichnung (der Radierer wirkt auch auf sie), sonst ein Foto (bleibt unter allem erhalten) */
type DrawingBase = { url: string; paper: boolean };

/**
 * Zeichenblatt bildschirmfüllend, für Finger, Stift und Maus. Ergebnis ist ein gewöhnliches Bild. `onSave` legt es ab;
 * das Blatt bleibt offen, bis das geklappt hat.
 */
export function DrawingDialog({ open, base, replaces, onSave, onClose }: { open: boolean; base?: DrawingBase; /** ändert ein Bild, statt eines einzufügen */ replaces?: boolean; onSave: (image: PreparedImage) => Promise<void>; onClose: () => void }) {
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent
        className="flex h-dvh max-w-none flex-col gap-3 rounded-none bg-background p-0 pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pb-[max(env(safe-area-inset-bottom),0.75rem)] pl-[env(safe-area-inset-left)] sm:max-w-none [&>[data-slot=dialog-close]]:right-[calc(env(safe-area-inset-right)+0.5rem)] [&>[data-slot=dialog-close]]:top-[calc(env(safe-area-inset-top)+0.25rem)]"
        onCloseAutoFocus={(e) => e.preventDefault()}
      >
        <DialogTitle className="flex h-13 shrink-0 items-center pr-14 pl-4">{t(base && !base.paper ? 'notes.photo.paint' : 'notes.draw.title')}</DialogTitle>
        <DialogDescription className="sr-only">{t('notes.draw.area')}</DialogDescription>
        <Board base={base} replaces={replaces} onSave={onSave} />
      </DialogContent>
    </Dialog>
  );
}

function newCanvas(size: { width: number; height: number }) {
  const canvas = document.createElement('canvas');
  canvas.width = size.width;
  canvas.height = size.height;
  return canvas;
}

function Board({ base, replaces, onSave }: { base?: DrawingBase; replaces?: boolean; onSave: (image: PreparedImage) => Promise<void> }) {
  const paper = !base || base.paper;
  const [tool, setTool] = useState<Tool>('pen');
  const [ink, setInk] = useState(INK);
  const [size, setSize] = useState<0 | 1 | 2>(1);
  const [sheet, setSheet] = useState<Sheet>({ strokes: [], undone: [] });
  const [area, setArea] = useState<{ width: number; height: number } | null>(base ? null : PAPER);
  const [saving, setSaving] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const picture = useRef<HTMLImageElement | null>(null);
  /** Alle fertigen Striche; nur der laufende kommt bei jeder Bewegung neu dazu */
  const done = useRef<HTMLCanvasElement | null>(null);
  const stroke = useRef<(Stroke & { pointer: number; touch: boolean }) | null>(null);
  /** Sobald ein Stift da ist, zeichnet der Finger nicht mehr mit: Das wäre meist der Handballen */
  const pen = useRef(false);
  const frame = useRef(0);
  useUnsaved(false, !saving && sheet.strokes.length > 0);

  const source = base?.url;
  useEffect(() => {
    if (!source) return;
    const image = new Image();
    image.onload = () => {
      picture.current = image;
      setArea({ width: image.naturalWidth, height: image.naturalHeight });
    };
    image.onerror = () => showError(new AppError('files.unsupported'), 'Bild zum Zeichnen öffnen');
    image.src = source;
    return () => {
      image.onload = image.onerror = null;
    };
  }, [source]);

  function show() {
    const ctx = canvas.current?.getContext('2d');
    if (!ctx || !area || !done.current) return;
    ctx.clearRect(0, 0, area.width, area.height);
    ctx.drawImage(done.current, 0, 0);
    if (stroke.current) drawStroke(ctx, stroke.current, paper);
  }

  /** Weißes Blatt mit der früheren Zeichnung; auf einem Foto durchsichtig */
  function ground(ctx: CanvasRenderingContext2D, all: boolean) {
    if (!all && !paper) return;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, area!.width, area!.height);
    if (picture.current) ctx.drawImage(picture.current, 0, 0);
  }

  const drawn = useRef<readonly Stroke[]>([]);
  useLayoutEffect(() => {
    if (!area) return;
    const added = done.current && sheet.strokes.length === drawn.current.length + 1 && drawn.current.every((s, i) => s === sheet.strokes[i]);
    done.current ??= newCanvas(area);
    const ctx = done.current.getContext('2d')!;
    if (added) drawStroke(ctx, sheet.strokes.at(-1)!, paper);
    else {
      ctx.clearRect(0, 0, area.width, area.height);
      ground(ctx, false);
      for (const s of sheet.strokes) drawStroke(ctx, s, paper);
    }
    drawn.current = sheet.strokes;
    show();
  }, [sheet.strokes, area]);
  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  function pointsOf(event: PointerEvent<HTMLCanvasElement>): Point[] {
    const box = event.currentTarget.getBoundingClientRect();
    const all = event.type === 'pointermove' ? (event.nativeEvent.getCoalescedEvents?.() ?? []) : [];
    return (all.length ? all : [event]).map((e) => ({ x: ((e.clientX - box.left) * area!.width) / box.width, y: ((e.clientY - box.top) * area!.height) / box.height }));
  }

  function down(event: PointerEvent<HTMLCanvasElement>) {
    if (!area || saving || event.button !== 0) return;
    const touch = event.pointerType === 'touch';
    if (event.pointerType === 'pen') pen.current = true;
    if (touch && pen.current) return;
    // Der Handballen lag schon auf, als der Stift kam: Sein Strich gilt nicht
    if (stroke.current && !(stroke.current.touch && !touch)) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    stroke.current = { tool, color: ink, width: strokeWidth(tool, size, area), points: pointsOf(event), pointer: event.pointerId, touch };
    show();
  }

  function move(event: PointerEvent<HTMLCanvasElement>) {
    if (stroke.current?.pointer !== event.pointerId) return;
    stroke.current.points.push(...pointsOf(event));
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(show);
  }

  function up(event: PointerEvent<HTMLCanvasElement>) {
    const current = stroke.current;
    if (current?.pointer !== event.pointerId) return;
    stroke.current = null;
    cancelAnimationFrame(frame.current);
    const { pointer: _pointer, touch: _touch, ...finished } = current;
    setSheet((before) => addStroke(before, finished));
  }

  async function save() {
    if (!area || !done.current || saving) return;
    setSaving(true);
    try {
      const result = newCanvas(area);
      const ctx = result.getContext('2d')!;
      if (!paper) ground(ctx, true);
      ctx.drawImage(done.current, 0, 0);
      const blob = await new Promise<Blob | null>((resolve) => result.toBlob(resolve, 'image/png'));
      if (!blob) throw new AppError('files.unsupported');
      // Striche auf Papier: als PNG klein und bei jedem Weiterzeichnen verlustfrei. Fotos wie sonst.
      const image: PreparedImage = paper && blob.size <= IMAGE_MAX_BYTES ? { data: await blob.arrayBuffer(), type: 'image/png', ext: 'png' } : await prepareImage(blob, PHOTO_MAX_SIDE);
      await onSave(image);
    } catch (error) {
      showError(error, 'Zeichnung speichern');
      setSaving(false);
    }
  }

  const sizeName = t(`notes.draw.size.${size}`);
  return (
    <>
      <div className="relative mx-3 min-h-0 flex-1">
        {area && !paper ? <img src={base.url} alt="" draggable={false} className={sheetClass} /> : null}
        {area ? (
          <canvas
            ref={canvas}
            width={area.width}
            height={area.height}
            role="img"
            aria-label={t('notes.draw.area')}
            onPointerDown={down}
            onPointerMove={move}
            onPointerUp={up}
            onPointerCancel={up}
            onContextMenu={(e) => e.preventDefault()}
            className={cn(sheetClass, 'cursor-crosshair touch-none')}
          />
        ) : null}
      </div>
      <div className="mx-auto flex w-full max-w-lg shrink-0 flex-col gap-2 px-3">
        <div role="toolbar" aria-label={t('notes.draw.tools')} className="flex justify-between gap-1">
          {TOOLS.map(({ tool: value, icon: Icon, label }) => (
            <Button key={value} type="button" size="icon" variant={tool === value ? 'default' : 'outline'} aria-pressed={tool === value} aria-label={t(label)} title={t(label)} onClick={() => setTool(value)}>
              <Icon />
            </Button>
          ))}
          <Button
            type="button"
            size="icon"
            variant="outline"
            aria-label={t('notes.draw.size', { size: sizeName })}
            title={t('notes.draw.size', { size: sizeName })}
            onClick={() => setSize(((size + 1) % 3) as 0 | 1 | 2)}
          >
            <span aria-hidden className={cn('rounded-full bg-current', ['size-1.5', 'size-3', 'size-5'][size])} />
          </Button>
          <Button type="button" size="icon" variant="outline" aria-label={t('notes.draw.undo')} title={t('notes.draw.undo')} disabled={!sheet.strokes.length || saving} onClick={() => setSheet(undo)}>
            <Undo2 />
          </Button>
          <Button type="button" size="icon" variant="outline" aria-label={t('notes.draw.redo')} title={t('notes.draw.redo')} disabled={!sheet.undone.length || saving} onClick={() => setSheet(redo)}>
            <Redo2 />
          </Button>
        </div>
        <div role="group" aria-label={t('notes.draw.colors')} className="flex justify-between gap-1">
          {INKS.map(({ color, label }) => (
            <button
              key={color}
              type="button"
              aria-pressed={ink === color}
              aria-label={t(label)}
              title={t(label)}
              onClick={() => {
                setInk(color);
                if (tool === 'eraser') setTool('pen');
              }}
              className={cn('flex size-11 items-center justify-center rounded-full border-2 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none', ink === color && tool !== 'eraser' ? 'border-foreground' : 'border-transparent')}
            >
              <span aria-hidden className="size-7 rounded-full border border-input" style={{ backgroundColor: color }} />
            </button>
          ))}
        </div>
        <Button type="button" onClick={() => void save()} disabled={!sheet.strokes.length || saving}>
          {t(saving ? 'notes.draw.saving' : replaces ? 'notes.draw.saveChange' : 'notes.draw.save')}
        </Button>
      </div>
    </>
  );
}

/** Foto und Zeichenfläche liegen genau übereinander */
const sheetClass = 'absolute inset-0 m-auto max-h-full max-w-full rounded-xl select-none [-webkit-touch-callout:none] ring-1 ring-border';
