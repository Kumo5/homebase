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
import { cn } from '@/shared/lib/utils';
import type { PriorityLevel } from '../data/priorities';
import { PRIORITY_COLORS, type PriorityColor, type PriorityRow } from '../data/tables';

/**
 * Aussehen der Prioritäten: Farbe (Design-Tokens --prio-…, keine festen Werte) und Symbol.
 * Tailwind braucht vollständige Klassennamen im Code, deshalb die festen Tabellen hier.
 */
export const PRIORITY_COLOR_CLASSES: Record<PriorityColor, { text: string; soft: string; border: string; swatch: string }> = {
  rot: { text: 'text-prio-rot', soft: 'bg-prio-rot/12', border: 'border-l-prio-rot', swatch: 'bg-prio-rot' },
  orange: { text: 'text-prio-orange', soft: 'bg-prio-orange/12', border: 'border-l-prio-orange', swatch: 'bg-prio-orange' },
  gelb: { text: 'text-prio-gelb', soft: 'bg-prio-gelb/14', border: 'border-l-prio-gelb', swatch: 'bg-prio-gelb' },
  gruen: { text: 'text-prio-gruen', soft: 'bg-prio-gruen/12', border: 'border-l-prio-gruen', swatch: 'bg-prio-gruen' },
  blau: { text: 'text-prio-blau', soft: 'bg-prio-blau/12', border: 'border-l-prio-blau', swatch: 'bg-prio-blau' },
  lila: { text: 'text-prio-lila', soft: 'bg-prio-lila/12', border: 'border-l-prio-lila', swatch: 'bg-prio-lila' },
  grau: { text: 'text-prio-grau', soft: 'bg-prio-grau/12', border: 'border-l-prio-grau', swatch: 'bg-prio-grau' },
};

export const PRIORITY_COLOR_CHOICES = PRIORITY_COLORS.map((key) => ({
  key,
  label: `shopping.color.${key}` as TextKey,
  ...PRIORITY_COLOR_CLASSES[key],
}));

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
  return (name && ICONS[name]) || Circle;
}

export function colorClasses(color: string | null | undefined) {
  return PRIORITY_COLOR_CLASSES[color as PriorityColor] ?? PRIORITY_COLOR_CLASSES.grau;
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
