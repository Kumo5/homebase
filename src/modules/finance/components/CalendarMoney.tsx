import { useId, useState } from 'react';
import { CalendarClock, ChevronDown, Lock, Wallet } from 'lucide-react';
import { t } from '@/shared/i18n';
import { cn } from '@/shared/lib/utils';
import type { MoneyEntry, MoneyLine } from '../data/calendar';
import { Money } from './Money';

const rowClass =
  'flex min-h-14 w-full items-center gap-3 px-4 py-2 text-left transition-colors hover:bg-muted/60 focus-visible:bg-muted/60 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none focus-visible:ring-inset';

/** Name einer Zeile für den Monat und Bildschirmleser */
export const moneyName = ({ entry, group }: MoneyLine): string => {
  if (group) return t('finance.calendar.many', { count: group.length });
  return entry.type === 'cancel' ? t('finance.calendar.cancelShort', { title: entry.row.title }) : entry.row.title;
};

export function MoneyIcon({ line, className }: { line: MoneyLine; className?: string }) {
  return line.entry?.type === 'cancel' ? (
    <CalendarClock aria-hidden className={cn('shrink-0 text-prio-orange', className)} />
  ) : (
    <Wallet aria-hidden className={cn('shrink-0 text-mod-finance', className)} />
  );
}

const Private = () => (
  <span className="flex items-center gap-1 text-sm text-muted-foreground">
    <Lock aria-hidden className="size-3.5 shrink-0" />
    {t('finance.pot.private')}
  </span>
);

/** Zeile in der Karte eines Kalendertages. `showPot`: Im persönlichen Haushalt liest ohnehin niemand mit. */
export function MoneyRow({ line, showPot, onOpen }: { line: MoneyLine; showPot: boolean; onOpen: (entry: MoneyEntry) => void }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const lock = showPot && line.pot === 'private' ? <Private /> : null;
  if (!line.group) {
    const { entry } = line;
    return (
      <li>
        <button type="button" onClick={() => onOpen(entry)} className={rowClass}>
          <MoneyIcon line={line} className="size-5" />
          <span className="min-w-0 flex-1">
            <span className="block font-medium [overflow-wrap:anywhere]">{entry.row.title}</span>
            <span className={cn('block text-sm', entry.type === 'cancel' ? 'font-medium text-prio-orange' : 'text-muted-foreground')}>
              {t(entry.type === 'cancel' ? 'finance.calendar.cancel' : entry.row.once_on ? 'finance.calendar.once' : 'finance.calendar.debit')}
            </span>
            {lock}
          </span>
          {entry.type === 'debit' ? (
            <span className="shrink-0 font-semibold">
              <Money cents={entry.cents} />
            </span>
          ) : null}
        </button>
      </li>
    );
  }
  return (
    <li>
      <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)} className={rowClass}>
        <MoneyIcon line={line} className="size-5" />
        <span className="min-w-0 flex-1">
          <span className="block font-medium">{moneyName(line)}</span>
          {open ? null : <span className="block truncate text-sm text-muted-foreground">{line.group.map((e) => e.row.title).join(', ')}</span>}
          {lock}
        </span>
        <span className="shrink-0 font-semibold">
          <Money cents={line.group.reduce((sum, e) => sum + e.cents, 0)} />
        </span>
        <ChevronDown aria-hidden className={cn('size-5 shrink-0 text-muted-foreground transition-transform', open && 'rotate-180')} />
      </button>
      <ul id={id} hidden={!open} className="border-t border-border">
        {line.group.map((entry) => (
          <li key={entry.key}>
            <button type="button" onClick={() => onOpen(entry)} className={cn(rowClass, 'min-h-11 pl-12')}>
              <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{entry.row.title}</span>
              <Money cents={entry.cents} />
            </button>
          </li>
        ))}
      </ul>
    </li>
  );
}
