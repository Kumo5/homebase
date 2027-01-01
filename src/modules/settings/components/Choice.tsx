import { cn } from '@/shared/lib/utils';

/** Auswahl aus zwei oder drei Möglichkeiten nebeneinander */
export function Choice<T extends string>({
  label,
  options,
  value,
  onChange,
  disabled,
}: {
  label: string;
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  disabled?: boolean;
}) {
  return (
    <div role="radiogroup" aria-label={label} className={cn('mt-2 grid gap-1 rounded-xl bg-muted p-1', options.length === 2 ? 'grid-cols-2' : 'grid-cols-3')}>
      {options.map(({ value: v, label: text }) => (
        <button
          key={v}
          type="button"
          role="radio"
          aria-checked={value === v}
          disabled={disabled}
          onClick={() => onChange(v)}
          className={cn(
            'min-h-11 rounded-lg px-1 text-[15px] font-medium outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50',
            value === v ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
          )}
        >
          {text}
        </button>
      ))}
    </div>
  );
}
