import { Check, UtensilsCrossed } from 'lucide-react';
import { t } from '@/shared/i18n';
import type { DishLine } from '../data/dishLines';

/** Zeile in der Karte eines Kalendertages */
export function DishRow({ line, onOpen }: { line: DishLine; onOpen: (line: DishLine) => void }) {
  return (
    <li>
      <button
        type="button"
        onClick={() => onOpen(line)}
        className="flex min-h-14 w-full items-center gap-3 px-4 py-2 text-left transition-colors hover:bg-muted/60 focus-visible:bg-muted/60 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none focus-visible:ring-inset"
      >
        <UtensilsCrossed aria-hidden className="size-5 shrink-0 text-mod-recipes" />
        <span className="min-w-0 flex-1">
          <span className="block font-medium [overflow-wrap:anywhere]">{line.title}</span>
          <span className="block text-sm text-muted-foreground">
            {[line.slot ? t(`recipes.slot.${line.slot}`) : null, line.cooked ? t('recipes.cooked').toLowerCase() : null].filter(Boolean).join(', ')}
          </span>
        </span>
        {line.cooked ? <Check aria-hidden className="size-5 shrink-0 text-prio-gruen" /> : null}
      </button>
    </li>
  );
}
