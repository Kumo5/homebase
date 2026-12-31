import { Minus, Plus, Users } from 'lucide-react';
import { t } from '@/shared/i18n';
import { SERVINGS_MAX } from '../data/tables';
import { servingsText } from './describe';

const stepButton =
  'flex size-11 shrink-0 items-center justify-center rounded-lg border border-input bg-card transition-colors hover:bg-muted disabled:opacity-50 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none';

/** Portionen mit − und + */
export function Servings({ value, onChange }: { value: number; onChange: (servings: number) => void }) {
  return (
    <div className="flex items-center gap-2">
      <button type="button" className={stepButton} disabled={value <= 1} aria-label={t('recipes.servings.less')} onClick={() => onChange(value - 1)}>
        <Minus aria-hidden className="size-5" />
      </button>
      <span aria-live="polite" className="inline-flex min-w-28 items-center justify-center gap-1.5 font-medium tabular-nums">
        <Users aria-hidden className="size-4 text-muted-foreground" />
        {servingsText(value)}
      </span>
      <button type="button" className={stepButton} disabled={value >= SERVINGS_MAX} aria-label={t('recipes.servings.more')} onClick={() => onChange(value + 1)}>
        <Plus aria-hidden className="size-5" />
      </button>
    </div>
  );
}
