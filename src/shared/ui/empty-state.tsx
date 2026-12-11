import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { ModuleIcon } from './module-icon';
import type { ModuleAccent } from '@/shared/modules/types';

/**
 * Leerer Zustand: Symbol, ein Satz, was hier hinkommt, und optional ein Knopf für die erste Aktion.
 */
export function EmptyState({
  icon,
  accent = 'default',
  title,
  text,
  action,
}: {
  icon: LucideIcon;
  accent?: ModuleAccent;
  title: string;
  text?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-start gap-3 rounded-xl border border-dashed border-border px-5 py-8 sm:items-center sm:px-8 sm:text-center">
      <ModuleIcon icon={icon} accent={accent} size="lg" />
      <h2 className="text-[19px] leading-snug font-semibold">{title}</h2>
      {text ? <p className="max-w-[46ch] text-muted-foreground">{text}</p> : null}
      {action ? <div className="pt-1">{action}</div> : null}
    </div>
  );
}
