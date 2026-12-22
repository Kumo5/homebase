import type { ReactNode } from 'react';
import { Check, SprayCan } from 'lucide-react';
import { t } from '@/shared/i18n';
import { cn } from '@/shared/lib/utils';
import { colorClasses } from '@/shared/ui/colors';
import type { CategoryRow } from '../data/tables';
import type { CategoryFilter as Filter } from '../data/views';
import { categoryIcon } from './categoryStyle';

function Chip({ active, onClick, icon, children }: { active: boolean; onClick: () => void; icon?: ReactNode; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        'inline-flex h-11 shrink-0 items-center gap-1.5 rounded-full border px-4 text-[15px] font-medium transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none',
        active ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card hover:bg-muted',
      )}
    >
      {active ? <Check aria-hidden className="size-4" /> : icon}
      {children}
    </button>
  );
}

/**
 * Filter-Zeile: Alle, Putzplan (eigene Ansicht, fasst alle Bereiche zusammen), jede Kategorie, ohne Kategorie.
 * Scrollt waagrecht wie im Einkauf, damit auf 360 px nichts umbricht.
 */
export function CategoryFilter({
  categories,
  value,
  onPlan,
  plan,
  onChange,
}: {
  categories: readonly CategoryRow[];
  value: Filter;
  /** Ist gerade der Putzplan offen? */
  plan: boolean;
  onPlan: () => void;
  onChange: (value: Filter) => void;
}) {
  return (
    <div
      role="group"
      aria-label={t('tasks.filter.label')}
      className="-mx-4 scrollbar-none flex gap-2 overflow-x-auto px-4 pb-1 md:mx-0 md:flex-wrap md:px-0"
    >
      <Chip active={!plan && !value} onClick={() => onChange(null)}>
        {t('tasks.filter.all')}
      </Chip>
      {categories.some((c) => c.cleaning_area) ? (
        <Chip active={plan} onClick={onPlan} icon={<SprayCan aria-hidden className="size-4 text-mod-tasks" />}>
          {t('tasks.plan.title')}
        </Chip>
      ) : null}
      {categories
        .filter((c) => !c.cleaning_area)
        .map((c) => {
          const Icon = categoryIcon(c.icon);
          return (
            <Chip
              key={c.id}
              active={!plan && value === c.id}
              onClick={() => onChange(c.id)}
              icon={<Icon aria-hidden className={cn('size-4', colorClasses(c.color).text)} />}
            >
              {c.name}
            </Chip>
          );
        })}
      <Chip active={!plan && value === 'ohne'} onClick={() => onChange('ohne')}>
        {t('tasks.category.none')}
      </Chip>
    </div>
  );
}
