import {
  ArrowDown,
  Calendar,
  Circle,
  CircleAlert,
  Clock,
  Flame,
  Hourglass,
  Snail,
  Star,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import { t, type TextKey } from '@/shared/i18n';
import { own } from '@/shared/lib/own';
import { cn } from '@/shared/lib/utils';
import { colorClasses } from '@/shared/ui/colors';
import type { PriorityLevel } from '../data/priorities';
import type { PriorityRow } from '../data/tables';

/** Aussehen der Prioritäten: Farbe (gemeinsame Tabelle in shared/ui/colors.ts) und Symbol. */
export { colorClasses };

const ICONS: Record<string, LucideIcon> = {
  flame: Flame,
  'circle-alert': CircleAlert,
  zap: Zap,
  star: Star,
  clock: Clock,
  calendar: Calendar,
  circle: Circle,
  hourglass: Hourglass,
  'arrow-down': ArrowDown,
  snail: Snail,
};

export const PRIORITY_ICON_CHOICES = Object.entries(ICONS).map(([key, Icon]) => ({
  key,
  Icon,
  label: `shopping.priorityIcon.${key}` as TextKey,
}));

export function priorityIcon(name: string | null | undefined): LucideIcon {
  return own(ICONS, name) ?? Circle;
}

/**
 * Kleines Schild in der Zeile: „Dringend“ mit Symbol. Wichtige Prioritäten kräftig (Farbe, fett),
 * weniger wichtige ruhig (gedämpft). „Normal“ zeigt nichts.
 */
export function PriorityBadge({
  priority,
  level,
  className,
}: {
  priority: PriorityRow | null;
  level: PriorityLevel;
  className?: string;
}) {
  if (!priority || level === 'normal') return null;
  const Icon = priorityIcon(priority.icon);
  const colors = colorClasses(priority.color);
  return (
    <span
      className={cn(
        'inline-flex max-w-full items-center gap-1 rounded-full text-[13px] leading-5',
        level === 'high' ? cn('px-2 font-semibold', colors.soft, colors.text) : 'font-medium text-muted-foreground',
        className,
      )}
    >
      <Icon aria-hidden className={cn('size-3.5 shrink-0', level === 'low' && colors.text)} strokeWidth={2.25} />
      <span className="sr-only">{t('shopping.priority.badge', { name: priority.name })}</span>
      <span aria-hidden className="truncate">
        {priority.name}
      </span>
    </span>
  );
}
