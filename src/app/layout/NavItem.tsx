import { NavLink, useLocation } from 'react-router';
import { LayoutGrid, type LucideIcon } from 'lucide-react';
import { t } from '@/shared/i18n';
import { cn } from '@/shared/lib/utils';
import { accentClasses } from '@/shared/modules/accent';
import type { ModuleAccent, ModuleManifest } from '@/shared/modules/types';

type Item = {
  path: string;
  label: string;
  icon: LucideIcon;
  accent: ModuleAccent;
  /** Taste am PC */
  shortcut?: string;
};

export function toItem(m: ModuleManifest): Item {
  return { path: m.path, label: t(m.title), icon: m.icon, accent: m.accent };
}

/** Gehört die offene Adresse zu diesem Bereich? */
export function isInside(pathname: string, path: string): boolean {
  return pathname === path || pathname.startsWith(`${path}/`);
}

const sideItem = 'flex min-h-11 items-center gap-3 rounded-lg text-[15px] font-medium transition-colors';
const sideIdle = 'text-muted-foreground hover:bg-accent hover:text-foreground';

/**
 * Punkt in der Seitenleiste (schmales Fenster: nur Symbol, sonst Symbol + Name). `active` überschreibt die Hervorhebung (nur optisch).
 * `sheet`: Das Blatt „Alle Bereiche“ ist offen. Der Tipp ersetzt dann dessen Verlaufsschritt; ist man schon genau dort, schließt er nur das Blatt.
 * `choose`: Die Leiste wird gerade bearbeitet, ein Tipp wählt den Bereich zum Verschieben, statt ihn zu öffnen.
 */
export function SideNavItem({
  item,
  compact,
  active,
  sheet,
  choose,
}: {
  item: Item;
  compact: boolean;
  active?: boolean;
  sheet?: { close: () => void };
  choose?: { on: boolean; toggle: () => void };
}) {
  const Icon = item.icon;
  const { pathname, search } = useLocation();
  return (
    <NavLink
      to={item.path}
      end={item.path === '/'}
      replace={sheet ? true : undefined}
      draggable={false}
      role={choose ? 'button' : undefined}
      aria-pressed={choose?.on}
      onKeyDown={(event) => {
        if (!choose || event.key !== ' ') return;
        event.preventDefault();
        choose.toggle();
      }}
      onClick={(event) => {
        if (choose) {
          event.preventDefault();
          choose.toggle();
          return;
        }
        if (!sheet || pathname + search !== item.path) return;
        event.preventDefault();
        sheet.close();
      }}
      title={compact ? item.label : undefined}
      aria-label={compact ? item.label : undefined}
      className={({ isActive: routeActive }) => {
        const isActive = active ?? routeActive;
        return cn(
          sideItem,
          compact ? 'justify-center px-0' : 'px-3',
          isActive ? cn(accentClasses[item.accent].soft, 'text-foreground') : sideIdle,
        );
      }}
    >
      {({ isActive }) => (
        <>
          <Icon
            className={cn('size-5 shrink-0', choose && 'motion-safe:wiggle', (active ?? isActive) && accentClasses[item.accent].text)}
            strokeWidth={(active ?? isActive) ? 2.2 : 1.8}
            aria-hidden
          />
          {compact ? null : <span className="truncate">{item.label}</span>}
          {item.shortcut && !compact && !choose ? (
            <kbd aria-hidden className="ml-auto rounded-md border border-border px-1.5 text-sm [@media(pointer:coarse)]:hidden">
              {item.shortcut}
            </kbd>
          ) : null}
        </>
      )}
    </NavLink>
  );
}

/** „Alle“ in der Seitenleiste, unter den gewählten Bereichen */
export function SideAllButton({ compact, active, open, onClick }: { compact: boolean; active: boolean; open: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={t('nav.allTitle')}
      data-side-all
      aria-haspopup="dialog"
      aria-expanded={open}
      className={cn(
        sideItem,
        'w-full shrink-0',
        compact ? 'justify-center' : 'px-3',
        active ? cn(accentClasses.default.soft, 'text-foreground') : sideIdle,
      )}
    >
      <LayoutGrid className={cn('size-5 shrink-0', active && accentClasses.default.text)} strokeWidth={active ? 2.2 : 1.8} aria-hidden />
      <span className={cn(compact && 'sr-only')}>{t('nav.all')}</span>
    </button>
  );
}
