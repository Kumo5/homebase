import { Lock, MapPin, Repeat, UsersRound } from 'lucide-react';
import type { HouseholdMember } from '@/shared/household/households';
import { t } from '@/shared/i18n';
import { cn } from '@/shared/lib/utils';
import { colorClasses } from '@/shared/ui/colors';
import type { Occurrence } from '../data/occurrences';
import { participantNames, shortWhen } from './describe';
import { movable, movableClass } from './MoveZone';

/** Zeile der Agenda: farbiger Streifen, Titel, darunter Uhrzeit, Ort und wer dabei ist. Tipp öffnet die Einzelheiten. */
export function AgendaItem({
  item,
  day,
  today,
  members,
  onOpen,
  canMove = false,
}: {
  item: Occurrence;
  /** Tag, unter dem der Termin steht */
  day: string;
  today: string;
  members: readonly HouseholdMember[];
  onOpen: (item: Occurrence) => void;
  /** lässt sich auf einen anderen Tag ziehen (Ganztägiges über der Zeitleiste der Woche) */
  canMove?: boolean;
}) {
  const names = participantNames(item.participants, members);
  return (
    <li>
      <button
        type="button"
        {...(canMove ? movable(item, day) : {})}
        onClick={() => onOpen(item)}
        className={cn(
          'flex min-h-14 w-full items-stretch gap-3 px-4 py-2.5 text-left transition-colors hover:bg-muted/60 focus-visible:bg-muted/60 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none focus-visible:ring-inset',
          canMove && movableClass,
        )}
      >
        <span aria-hidden className={cn('w-1 shrink-0 rounded-full', colorClasses(item.color).swatch)} />
        <span className="min-w-0 flex-1">
          <span className="block font-medium [overflow-wrap:anywhere]">{item.title}</span>
          <span className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-sm text-muted-foreground">
            <span className="tabular-nums">{shortWhen(item, day, today)}</span>
            {item.location ? (
              <span className="inline-flex min-w-0 items-center gap-1">
                <MapPin aria-hidden className="size-3.5 shrink-0" />
                <span className="sr-only">{t('calendar.detail.place')}: </span>
                <span className="[overflow-wrap:anywhere]">{item.location}</span>
              </span>
            ) : null}
            {names.length ? (
              <span className="inline-flex min-w-0 items-center gap-1">
                <UsersRound aria-hidden className="size-3.5 shrink-0" />
                <span className="sr-only">{t('calendar.with')}: </span>
                <span className="[overflow-wrap:anywhere]">{names.join(', ')}</span>
              </span>
            ) : null}
            {item.isSeries ? (
              <span className="inline-flex items-center gap-1">
                <Repeat aria-hidden className="size-3.5 shrink-0" />
                {item.changed ? t('calendar.changed') : <span className="sr-only">{t('calendar.detail.repeat')}</span>}
              </span>
            ) : null}
            {item.event.visibility === 'private' ? (
              <span className="inline-flex items-center gap-1">
                <Lock aria-hidden className="size-3.5 shrink-0" />
                {t('calendar.private')}
              </span>
            ) : null}
          </span>
        </span>
      </button>
    </li>
  );
}
