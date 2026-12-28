import { useState } from 'react';
import { t } from '@/shared/i18n';
import { cn } from '@/shared/lib/utils';
import { monthOf, onceCents } from '../data/finance';
import type { FinanceRow } from '../data/tables';
import { dayName, monthName } from './describe';
import { card, More, Nothing, Row, Total } from './EntryList';
import { Money } from './Money';

/** Einmaliges: der gezeigte Monat mit Summe, darunter die übrigen geplanten Monate, frühere auf Wunsch */
export function OnceList({ entries, today, month: shown, onOpen }: { entries: readonly FinanceRow[]; today: string; month: string; onOpen: (row: FinanceRow) => void }) {
  const [earlier, setEarlier] = useState(false);
  const now = monthOf(today);
  const own = entries.filter((e) => e.once_on).sort((a, b) => a.once_on!.localeCompare(b.once_on!) || a.title.localeCompare(b.title, 'de'));
  if (!own.length) return <p className={cn(card, 'px-4 py-4 text-muted-foreground')}>{t('finance.empty.once')}</p>;
  const byMonth = new Map<string, FinanceRow[]>();
  for (const e of own) byMonth.set(monthOf(e.once_on!), [...(byMonth.get(monthOf(e.once_on!)) ?? []), e]);
  const months = [...byMonth.keys()].filter((m) => m !== shown);
  const past = months.filter((m) => m < now).reverse();
  const list = (rows: readonly FinanceRow[], faint = false) => (
    <ul>
      {rows.map((row) => (
        <Row key={row.id} title={row.title} amount={<Money cents={onceCents(row)} signed />} faint={faint} onClick={() => onOpen(row)}>
          <span className="block text-sm text-muted-foreground [overflow-wrap:anywhere]">{[dayName(row.once_on!, today), row.category].filter(Boolean).join(', ')}</span>
        </Row>
      ))}
    </ul>
  );
  const section = (month: string) => (
    <section key={month} className={card}>
      <h3 className="flex flex-wrap items-baseline gap-x-2 px-2 pt-2 pb-1">
        <span className="font-semibold">{monthName(month, today, true)}</span>
        {month > now ? <span className="text-sm text-muted-foreground">{t('finance.once.planned')}</span> : null}
      </h3>
      {list(byMonth.get(month)!, true)}
    </section>
  );
  const current = byMonth.get(shown) ?? [];
  return (
    <div className="flex flex-col gap-4">
      <section className={card}>
        {current.length ? list(current) : <Nothing>{t('finance.none.once', { month: monthName(shown, today) })}</Nothing>}
        <Total cents={current.reduce((sum, e) => sum + onceCents(e), 0)} signed />
      </section>
      {months.filter((m) => m >= now).map(section)}
      {past.length ? (
        <More open={earlier} onClick={() => setEarlier(!earlier)}>
          {t(earlier ? 'finance.once.less' : 'finance.once.earlier')}
        </More>
      ) : null}
      {earlier ? past.map(section) : null}
    </div>
  );
}
