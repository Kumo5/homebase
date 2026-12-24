import { Lock, Users } from 'lucide-react';
import { t } from '@/shared/i18n';
import { cn } from '@/shared/lib/utils';
import type { Pot } from '../data/finance';

const POTS = [
  { pot: 'private', icon: Lock },
  { pot: 'household', icon: Users },
] as const;

/** Umschalter „Nur für mich | Für alle“, auf der Seite und im Formular */
export function PotSwitch({ value, onChange, label, describedBy, className }: { value: Pot; onChange: (pot: Pot) => void; label: string; describedBy?: string; className?: string }) {
  return (
    <div role="group" aria-label={label} aria-describedby={describedBy} className={cn('grid grid-cols-2 gap-1 rounded-xl bg-muted p-1', className)}>
      {POTS.map(({ pot, icon: Icon }) => (
        <button
          key={pot}
          type="button"
          aria-pressed={value === pot}
          onClick={() => onChange(pot)}
          className={cn(
            'flex min-h-11 items-center justify-center gap-2 rounded-lg px-2 text-[15px] font-medium transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none',
            value === pot ? 'bg-card font-semibold' : 'text-muted-foreground hover:text-foreground',
          )}
        >
          <Icon aria-hidden className={cn('size-4', value === pot && 'text-mod-finance')} />
          {t(`finance.pot.${pot}`)}
        </button>
      ))}
    </div>
  );
}
