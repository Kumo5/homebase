import type { ReactNode } from 'react';
import { Check } from 'lucide-react';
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
 * Filter-Zeile der Aufgaben: „Nur meine“, dann alle, jede Kategorie, ohne Kategorie (Bereiche stehen im Putzplan).
 * Scrollt waagrecht wie im Einkauf, damit auf 360 px nichts umbricht.
 */
export function CategoryFilter({
  categories,
  value,
  onChange,
  mine,
}: {
  /** ohne Putzplan-Bereiche */
  categories: readonly CategoryRow[];
  value: Filter;
  onChange: (value: Filter) => void;
  /** null = „Nur meine“ gibt es hier nicht (allein oder Gast) */
  mine: { active: boolean; onToggle: () => void } | null;
}) {
  if (!mine && !categories.length) return null;
  return (
    <div
      role="group"
      aria-label={t('tasks.filter.label')}
      className="-mx-4 scrollbar-none flex items-center gap-2 overflow-x-auto px-4 pb-1 pc:mx-0 pc:flex-wrap pc:px-0"
    >
      {mine ? (
        <Chip active={mine.active} onClick={mine.onToggle}>
          {t('tasks.onlyMine')}
        </Chip>
      ) : null}
      {mine && categories.length ? <span aria-hidden className="h-6 w-px shrink-0 bg-border" /> : null}
      {categories.length ? (
        <>
          <Chip active={!value} onClick={() => onChange(null)}>
            {t('tasks.filter.all')}
          </Chip>
          {categories.map((c) => {
            const Icon = categoryIcon(c.icon);
            return (
              <Chip
                key={c.id}
                active={value === c.id}
                onClick={() => onChange(c.id)}
                icon={<Icon aria-hidden className={cn('size-4', colorClasses(c.color).text)} />}
              >
                {c.name}
              </Chip>
            );
          })}
          <Chip active={value === 'ohne'} onClick={() => onChange('ohne')}>
            {t('tasks.category.none')}
          </Chip>
        </>
      ) : null}
    </div>
  );
}
