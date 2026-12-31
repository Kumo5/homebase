import type { ReactNode } from 'react';
import { CalendarDays, CalendarRange, Grid3x3, List, Menu, Square, ZoomIn, ZoomOut } from 'lucide-react';
import type { HouseholdMember } from '@/shared/household/households';
import { t } from '@/shared/i18n';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/shared/ui/dropdown-menu';
import { CALENDAR_VIEWS, isView, type CalendarView } from '../data/periods';

const VIEW_ICONS = { jahr: Grid3x3, monat: CalendarDays, woche: CalendarRange, tag: Square, agenda: List } as const;
const ALL = 'alle';

export type Zoom = {
  /** null = am Ende */
  onIn: (() => void) | null;
  onOut: (() => void) | null;
  /** für Bildschirmleser */
  name: string;
};

export type Filters = {
  /** null = hier gibt es keine Aufgaben */
  tasks: { shown: boolean; onToggle: () => void } | null;
  /** null = keine Finanzen (Gäste, ausgeblendet, nichts eingetragen) */
  money: { shown: boolean; onToggle: () => void } | null;
  /** null = keine Gerichte (Rezepte ausgeblendet, nichts geplant) */
  dishes: { shown: boolean; onToggle: () => void } | null;
  /** leer, wenn man allein im Haushalt ist */
  members: readonly HouseholdMember[];
  person: HouseholdMember | null;
  onPerson: (id: string | null) => void;
};

export const nameOf = (m: HouseholdMember) => (m.isMe ? t('calendar.person.me') : (m.name ?? t('members.unnamed')));

/** Alles, was man nicht ständig braucht: Ansichten, Größe, Aufgaben, Finanzen, Person */
export function CalendarMenu({ view, onView, zoom, tasks, money, dishes, members, person, onPerson }: Filters & { view: CalendarView; onView: (view: CalendarView) => void; zoom: Zoom | null }) {
  // Mehrmals tippen können, ohne das Menü neu zu öffnen
  const zoomItem = (go: (() => void) | null, label: string, icon: ReactNode) => (
    <DropdownMenuItem
      disabled={!go}
      onSelect={(event) => {
        event.preventDefault();
        go?.();
      }}
      className="gap-3"
    >
      {icon}
      {label}
    </DropdownMenuItem>
  );
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="-ml-2 shrink-0" aria-label={t('calendar.menu', { view: t(`calendar.view.${view}`) })}>
          <Menu className="size-5" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="min-w-60">
        <DropdownMenuRadioGroup value={view} onValueChange={(next) => isView(next) && onView(next)} aria-label={t('calendar.view.label')}>
          {CALENDAR_VIEWS.map((name) => {
            const Icon = VIEW_ICONS[name];
            return (
              <DropdownMenuRadioItem key={name} value={name} className={cn('gap-3', view === name && 'bg-accent font-semibold')}>
                <Icon aria-hidden />
                {t(`calendar.view.${name}`)}
              </DropdownMenuRadioItem>
            );
          })}
        </DropdownMenuRadioGroup>
        {zoom ? (
          <>
            <DropdownMenuSeparator />
            {zoomItem(zoom.onIn, t('calendar.zoom.in'), <ZoomIn aria-hidden />)}
            {zoomItem(zoom.onOut, t('calendar.zoom.out'), <ZoomOut aria-hidden />)}
          </>
        ) : null}
        {tasks || money || dishes ? (
          <>
            <DropdownMenuSeparator />
            {tasks ? (
              <DropdownMenuCheckboxItem checked={tasks.shown} onCheckedChange={tasks.onToggle}>
                {t('calendar.tasks.show')}
              </DropdownMenuCheckboxItem>
            ) : null}
            {money ? (
              <DropdownMenuCheckboxItem checked={money.shown} onCheckedChange={money.onToggle}>
                {t('calendar.money.show')}
              </DropdownMenuCheckboxItem>
            ) : null}
            {dishes ? (
              <DropdownMenuCheckboxItem checked={dishes.shown} onCheckedChange={dishes.onToggle}>
                {t('calendar.dishes.show')}
              </DropdownMenuCheckboxItem>
            ) : null}
          </>
        ) : null}
        {members.length ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuLabel>{t('calendar.person.label')}</DropdownMenuLabel>
            <DropdownMenuRadioGroup value={person?.id ?? ALL} onValueChange={(id) => onPerson(id === ALL ? null : id)}>
              <DropdownMenuRadioItem value={ALL}>{t('calendar.person.all')}</DropdownMenuRadioItem>
              {members.map((m) => (
                <DropdownMenuRadioItem key={m.id} value={m.id}>
                  {nameOf(m)}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
