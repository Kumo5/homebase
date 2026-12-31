import { t } from '@/shared/i18n';
import type { TextKey } from '@/shared/i18n';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import type { Box, Span } from '../data/places';
import type { Grip } from '../data/resize';
import { isFlipped, type Places } from './usePlaces';

const GRIPS: Record<Grip, { area: string; mark: string }> = {
  x: { area: 'top-1/2 h-20 max-h-full w-11 -translate-y-1/2 cursor-ew-resize', mark: 'h-12 max-h-1/2 w-1.5 rounded-full' },
  y: { area: '-bottom-5.5 left-1/2 h-11 w-20 -translate-x-1/2 cursor-ns-resize', mark: 'h-1.5 w-12 rounded-full' },
  c: { area: '-bottom-5.5 size-11', mark: 'size-4 rounded-full' },
};

/** Grüne Griffe am Gewählten, nur in Richtungen, in denen es andere Größen gibt. Ohne Ziehen geht es über die Auswahl der Größe. */
export function Grips({ box, columns, spans }: { box: Box; columns: number; spans: readonly Span[] }) {
  const flip = isFlipped(box, columns);
  const x = spans.some(([w]) => w !== box.w);
  const y = spans.some(([, h]) => h !== box.h);
  // Am Symbol ist nur für einen Platz
  const shown: Grip[] = box.w === 1 && box.h === 1 && x && y ? ['c'] : [...(x ? (['x'] as const) : []), ...(y ? (['y'] as const) : []), ...(x && y && box.h > 1 ? (['c'] as const) : [])];
  // Auch die übrigen bleiben im Dokument: Verschwände der angefasste, verlöre ihn der Finger
  return (Object.keys(GRIPS) as Grip[]).map((grip) => (
    <span
      key={grip}
      aria-hidden
      data-grip={grip}
      data-no-drag
      className={cn(
        'absolute z-2 grid touch-none place-items-center',
        GRIPS[grip].area,
        !shown.includes(grip) && 'pointer-events-none opacity-0',
        grip !== 'y' && (flip ? '-left-5.5' : '-right-5.5'),
        grip === 'c' && (flip ? 'cursor-nesw-resize' : 'cursor-nwse-resize'),
      )}
    >
      <span className={cn('bg-primary ring-[2.5px] ring-background', GRIPS[grip].mark)} />
    </span>
  ));
}

/** Rahmen am neuen Platz, solange das Element unter dem Finger liegt */
export const Slot = () => <span aria-hidden className="pointer-events-none absolute inset-0 rounded-2xl border-3 border-dashed border-primary bg-primary/10" />;

/** Name der Größe, während man sie zieht */
export const SizeTag = ({ children }: { children: string }) => (
  <span aria-hidden className="pointer-events-none absolute top-1/2 left-1/2 z-3 -translate-1/2 rounded-full bg-primary px-4 py-1.5 font-semibold whitespace-nowrap text-primary-foreground shadow-float">
    {children}
  </span>
);

const STEPS: { dx: number; dy: number; label: TextKey }[] = [
  { dx: -1, dy: 0, label: 'home.spot.left' },
  { dx: 0, dy: -1, label: 'home.spot.up' },
  { dx: 0, dy: 1, label: 'home.spot.down' },
  { dx: 1, dy: 0, label: 'home.spot.right' },
];

/** Verschieben ohne Ziehen: das Gewählte ein Feld weiter */
export const SpotButtons = ({ places }: { places: Places }) => (
  <div data-no-drag className="grid grid-cols-4 gap-2">
    {STEPS.map(({ dx, dy, label }) => (
      <Button key={label} variant="outline" aria-disabled={!places.canStep(dx, dy)} className="px-0 text-sm aria-disabled:opacity-50" onClick={() => places.step(dx, dy)}>
        {t(label)}
      </Button>
    ))}
  </div>
);
