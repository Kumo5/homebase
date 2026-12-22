import { Check } from 'lucide-react';
import { t } from '@/shared/i18n';
import { cn } from '@/shared/lib/utils';
import { COLOR_CHOICES, type ColorName } from './colors';

/** Farbe aus den Design-Tokens wählen (Prioritäten, Kategorien der Aufgaben) */
export function ColorPicker({ label, value, onChange }: { label: string; value: ColorName; onChange: (color: ColorName) => void }) {
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="pb-2 text-[15px] font-medium">{label}</legend>
      <div className="flex flex-wrap gap-1">
        {COLOR_CHOICES.map((choice) => {
          const active = value === choice.key;
          return (
            <button
              key={choice.key}
              type="button"
              aria-pressed={active}
              aria-label={t(choice.label)}
              title={t(choice.label)}
              onClick={() => onChange(choice.key)}
              className={cn(
                'flex size-11 items-center justify-center rounded-full border-2 transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none',
                active ? 'border-foreground' : 'border-transparent',
              )}
            >
              <span aria-hidden className={cn('flex size-7 items-center justify-center rounded-full text-on-accent', choice.swatch)}>
                {active ? <Check className="size-4" strokeWidth={2.5} /> : null}
              </span>
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}
