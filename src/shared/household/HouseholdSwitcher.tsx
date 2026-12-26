import { ChevronDown, ChevronsUpDown, House, Settings2 } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router';
import { notify } from '@/shared/ui/notify';
import { t } from '@/shared/i18n';
import { cn } from '@/shared/lib/utils';
import { useData } from '@/shared/sync/DataProvider';
import { Button } from '@/shared/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/shared/ui/dropdown-menu';

/**
 * Haushalt wechseln (Phase 7a): Kopfzeile der Startseite (Handy, als kleine Kapsel) und Seitenleiste (PC). Erscheint erst, wenn es mehr als
 * einen Haushalt gibt. Nach dem Wechsel geht es zur Startseite, weil Adressen wie „?liste=…“ zum alten
 * Haushalt gehören.
 */
export function HouseholdSwitcher({ pill = false, className }: { pill?: boolean; className?: string }) {
  const { households, householdId, switchHousehold } = useData();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  if (households.length < 2) return null;
  const current = households.find((h) => h.id === householdId) ?? households[0]!;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        {pill ? (
          <button
            type="button"
            aria-label={t('households.switcher', { name: current.name })}
            className={cn('flex min-h-11 max-w-full items-center rounded-2xl text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50', className)}
          >
            <span className="flex min-w-0 items-center gap-1 rounded-2xl bg-primary/12 py-1.5 pr-2 pl-3 text-sm leading-5 font-semibold">
              <span className="min-w-0 [overflow-wrap:anywhere]">{current.name}</span>
              <ChevronDown aria-hidden className="size-4 shrink-0 text-muted-foreground" />
            </span>
          </button>
        ) : (
          <Button
            variant="outline"
            className={cn('max-w-full min-w-0 justify-start', className)}
            aria-label={t('households.switcher', { name: current.name })}
          >
            <House data-icon="inline-start" aria-hidden />
            <span className="min-w-0 truncate">{current.name}</span>
            <ChevronsUpDown data-icon="inline-end" className="ml-auto opacity-60" aria-hidden />
          </Button>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-w-[min(20rem,calc(100vw-2rem))]">
        <DropdownMenuRadioGroup
          value={householdId}
          onValueChange={(id) => {
            if (id === householdId) return;
            const next = households.find((h) => h.id === id);
            switchHousehold(id);
            if (pathname !== '/') navigate('/');
            if (next) notify.info(t('households.switched', { name: next.name }));
          }}
        >
          {households.map((h) => (
            <DropdownMenuRadioItem key={h.id} value={h.id}>
              <span className="flex min-w-0 flex-col">
                <span className="truncate">{h.name}</span>
                <span className="text-xs text-muted-foreground">
                  {h.personal ? t('households.personal') : t(`households.role.${h.role}`)}
                </span>
              </span>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => navigate('/einstellungen')}>
          <Settings2 aria-hidden />
          {t('households.manage')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
