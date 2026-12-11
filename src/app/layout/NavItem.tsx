import { NavLink } from 'react-router';
import { Ellipsis, type LucideIcon } from 'lucide-react';
import { t } from '@/shared/i18n';
import { cn } from '@/shared/lib/utils';
import { accentClasses } from '@/shared/modules/accent';
import type { ModuleAccent, ModuleManifest } from '@/shared/modules/types';

type Item = { path: string; label: string; icon: LucideIcon; accent: ModuleAccent };

export function toItem(m: ModuleManifest): Item {
  return { path: m.path, label: t(m.title), icon: m.icon, accent: m.accent };
}

export const moreItem: Item = { path: '/mehr', label: t('nav.more'), icon: Ellipsis, accent: 'default' };

/**
 * Punkt in der unteren Leiste (Handy): Symbol über kurzer Beschriftung.
 * `forceActive`: „Mehr“ leuchtet auch, wenn gerade ein Bereich aus der Mehr-Übersicht offen ist (nur optisch;
 * für Screenreader bleibt die tatsächlich offene Seite „aktuell“).
 */
export function BottomNavItem({ item, forceActive = false }: { item: Item; forceActive?: boolean }) {
  const Icon = item.icon;
  return (
    <NavLink
      to={item.path}
      end={item.path === '/'}
      className={({ isActive: routeActive }) => {
        const isActive = routeActive || forceActive;
        return cn(
          'flex min-h-14 min-w-16 flex-1 flex-col items-center justify-center gap-0.5 rounded-lg px-1 text-xs font-medium transition-colors',
          isActive ? cn('font-bold', accentClasses[item.accent].text) : 'text-muted-foreground hover:text-foreground',
        );
      }}
    >
      {({ isActive: routeActive }) => {
        const isActive = routeActive || forceActive;
        return (
        <>
          <span
            className={cn(
              'flex h-7 w-12 items-center justify-center rounded-full transition-colors duration-200',
              isActive && accentClasses[item.accent].soft,
            )}
          >
            <Icon className="size-[22px]" strokeWidth={isActive ? 2.2 : 1.8} aria-hidden />
          </span>
          {item.label}
        </>
        );
      }}
    </NavLink>
  );
}

/** Punkt in der Seitenleiste (Tablet: nur Symbol, PC: Symbol + Name). */
export function SideNavItem({ item, compact }: { item: Item; compact: boolean }) {
  const Icon = item.icon;
  return (
    <NavLink
      to={item.path}
      end={item.path === '/'}
      title={compact ? item.label : undefined}
      aria-label={compact ? item.label : undefined}
      className={({ isActive }) =>
        cn(
          'flex min-h-11 items-center gap-3 rounded-lg text-[15px] font-medium transition-colors',
          compact ? 'justify-center px-0' : 'px-3',
          isActive
            ? cn(accentClasses[item.accent].soft, 'text-foreground')
            : 'text-muted-foreground hover:bg-accent hover:text-foreground',
        )
      }
    >
      {({ isActive }) => (
        <>
          <Icon
            className={cn('size-5 shrink-0', isActive && accentClasses[item.accent].text)}
            strokeWidth={isActive ? 2.2 : 1.8}
            aria-hidden
          />
          {compact ? null : <span className="truncate">{item.label}</span>}
        </>
      )}
    </NavLink>
  );
}
