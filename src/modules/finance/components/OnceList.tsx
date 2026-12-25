import { useState } from 'react';
import { t } from '@/shared/i18n';
import { cn } from '@/shared/lib/utils';
import { monthOf, onceCents } from '../data/finance';
import type { FinanceRow } from '../data/tables';
import { dayName, monthName } from './describe';
import { Money } from './Money';

const card = 'rounded-2xl border border-border bg-card px-2 py-1';

/** Einmalige Einnahmen und Ausgaben nach Monat: dieser und die geplanten, frühere auf Wunsch */
export function OnceList({ entries, today, onOpen }: { entries: readonly FinanceRow[]; today: string; onOpen: (row: FinanceRow) => void }) {
  const [earlier, setEarlier] = useState(false);
  const now = monthOf(today);
  const own = entries.filter((e) => e.once_on).sort((a, b) => a.once_on!.localeCompare(b.once_on!) || a.title.localeCompare(b.title, 'de'));
  if (!own.length) return <p className={cn(card, 'px-4 py-4 text-muted-foreground')}>{t('finance.empty.once')}</p>;
  const byMonth = new Map<string, FinanceRow[]>();
  for (const e of own) byMonth.set(monthOf(e.once_on!), [...(byMonth.get(monthOf(e.once_on!)) ?? []), e]);
  const months = [...byMonth.keys()];
  const past = months.filter((m) => m < now).reverse();
  const section = (month: string) => (
    <section key={month} className={card}>
      <h3 className="flex flex-wrap items-baseline gap-x-2 px-2 pt-2 pb-1">
        <span className="font-semibold">{monthName(month, today, true)}</span>
        {month > now ? <span className="text-sm text-muted-foreground">{t('finance.once.planned')}</span> : null}
      </h3>
      <ul>
        {byMonth.get(month)!.map((row) => (
          <li key={row.id} className="border-t border-border">
            <button
              type="button"
              onClick={() => onOpen(row)}
              className="flex min-h-13 w-full items-center gap-3 rounded-lg px-2 py-2 text-left transition-colors hover:bg-muted/60 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
            >
              <span className="min-w-0 flex-1">
                <span className="block [overflow-wrap:anywhere]">{row.title}</span>
                <span className="block text-sm text-muted-foreground [overflow-wrap:anywhere]">
                  {[dayName(row.once_on!, today), row.category].filter(Boolean).join(', ')}
                </span>
              </span>
              <span className="shrink-0 font-semibold">
                <Money cents={onceCents(row)} signed />
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
  return (
    <div className="flex flex-col gap-4">
      {months.filter((m) => m >= now).map(section)}
      {past.length ? (
        <button
          type="button"
          aria-expanded={earlier}
          onClick={() => setEarlier(!earlier)}
          className="min-h-11 self-start rounded-lg px-2 font-semibold text-primary focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
        >
          {t(earlier ? 'finance.once.less' : 'finance.once.earlier')}
        </button>
      ) : null}
      {earlier ? past.map(section) : null}
    </div>
  );
}
