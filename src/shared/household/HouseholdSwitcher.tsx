import { ChevronsUpDown, House, Settings2 } from 'lucide-react';
import { useNavigate } from 'react-router';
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
 * Haushalt wechseln (Phase 7a): Startseite (Handy) und Seitenleiste (PC). Erscheint erst, wenn es mehr als
 * einen Haushalt gibt. Nach dem Wechsel geht es zur Startseite, weil Adressen wie „?liste=…“ zum alten
 * Haushalt gehören.
 */
export function HouseholdSwitcher({ className }: { className?: string }) {
  const { households, householdId, switchHousehold } = useData();
  const navigate = useNavigate();
  if (households.length < 2) return null;
  const current = households.find((h) => h.id === householdId) ?? households[0]!;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="outline"
          className={cn('max-w-full min-w-0 justify-start', className)}
          aria-label={t('households.switcher', { name: current.name })}
        >
          <House data-icon="inline-start" aria-hidden />
          <span className="min-w-0 truncate">{current.name}</span>
          <ChevronsUpDown data-icon="inline-end" className="ml-auto opacity-60" aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-w-[min(20rem,calc(100vw-2rem))]">
        <DropdownMenuRadioGroup
          value={householdId}
          onValueChange={(id) => {
            if (id === householdId) return;
            const next = households.find((h) => h.id === id);
            switchHousehold(id);
            navigate('/');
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
