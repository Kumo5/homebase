import type { LucideIcon } from 'lucide-react';
import { cn } from '@/shared/lib/utils';
import { accentClasses } from '@/shared/modules/accent';
import type { ModuleAccent } from '@/shared/modules/types';

/** Modulsymbol in der Akzentfarbe auf leicht getöntem Grund. */
export function ModuleIcon({
  icon: Icon,
  accent,
  size = 'md',
  className,
}: {
  icon: LucideIcon;
  accent: ModuleAccent;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}) {
  const box = { sm: 'size-8 rounded-md', md: 'size-10 rounded-lg', lg: 'size-14 rounded-xl' }[size];
  const glyph = { sm: 'size-4', md: 'size-5', lg: 'size-7' }[size];
  return (
    <span
      aria-hidden
      className={cn('inline-flex shrink-0 items-center justify-center', box, accentClasses[accent].soft, className)}
    >
      <Icon className={cn(glyph, accentClasses[accent].text)} strokeWidth={1.9} />
    </span>
  );
}
