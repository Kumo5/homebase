import type { ComponentProps } from 'react';
import { Switch as SwitchPrimitive } from 'radix-ui';
import { cn } from '@/shared/lib/utils';

/** Schalter an/aus. Die Fläche zum Antippen ist 44 px hoch, sichtbar ist nur die Schiene. */
export function Switch({ className, ...props }: ComponentProps<typeof SwitchPrimitive.Root>) {
  return (
    <SwitchPrimitive.Root
      {...props}
      className={cn(
        'group flex h-11 w-14 shrink-0 items-center justify-center rounded-lg outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-60',
        className,
      )}
    >
      <span
        className="flex h-7 w-12 items-center rounded-full bg-muted-foreground/60 p-0.5 transition-colors group-data-[state=checked]:bg-primary motion-reduce:transition-none"
      >
        <SwitchPrimitive.Thumb className="size-6 rounded-full bg-card transition-transform data-[state=checked]:translate-x-5 motion-reduce:transition-none" />
      </span>
    </SwitchPrimitive.Root>
  );
}
