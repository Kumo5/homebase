import { cn } from '@/shared/lib/utils';
import { accentClasses } from '@/shared/modules/accent';
import type { ModuleAccent } from '@/shared/modules/types';

/**
 * Zahl oder Punkt an der Ecke eines Symbols auf der Startseite am Handy. Steht im Link hinter dem Namen, damit
 * Bildschirmleser „Einkauf, 7 offene Einträge“ vorlesen. `label` = null: nichts zu zeigen.
 */
export function HomeMark({ label, count, accent = 'default' }: { label: string | null; /** ohne Zahl: Punkt */ count?: number; accent?: ModuleAccent }) {
  if (!label) return null;
  return (
    <>
      <span
        aria-hidden
        className={cn(
          'absolute left-[calc(50%+var(--icon,56px)/2-17px)] grid place-items-center rounded-full ring-[2.5px] ring-background',
          count === undefined
            ? 'top-0.5 left-[calc(50%+var(--icon,56px)/2-11px)] size-[15px] bg-prio-orange'
            : cn('-top-0.5 h-6 min-w-6 px-1.5 text-[13px] leading-none font-bold tabular-nums', accentClasses[accent].solid),
        )}
      >
        {count === undefined ? null : count > 99 ? '99+' : count}
      </span>
      <span className="sr-only">, {label}</span>
    </>
  );
}
