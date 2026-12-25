import { CalendarClock, TrendingUp } from 'lucide-react';
import { nameKey } from '@/shared/catalog/names';
import { t } from '@/shared/i18n';
import { cn } from '@/shared/lib/utils';
import { activeStep, byCategory, currentStep, isOver, monthOf, nextDue, nextStep, noticeOf, perMonth, type Kind } from '../data/finance';
import type { FinanceRow } from '../data/tables';
import { dayName, monthName, noticeText } from './describe';
import { Money, WithMoney } from './Money';

const card = 'rounded-2xl border border-border bg-card px-2 py-1';

/** Einnahmen oder Fixkosten nach Kategorie, Budgets in einer Karte, Beendetes am Ende */
export function EntryList({ kind, entries, today, onOpen }: { kind: Kind; entries: readonly FinanceRow[]; today: string; onOpen: (row: FinanceRow) => void }) {
  const month = monthOf(today);
  const own = entries.filter((e) => e.kind === kind && !e.once_on);
  // Im letzten Monat zählt der Eintrag noch ganz und bleibt deshalb in seiner Kategorie
  const past = (e: FinanceRow) => e.ends_on !== null && e.ends_on < month;
  const over = own.filter(past).sort((a, b) => (a.ends_on! < b.ends_on! ? 1 : -1));
  const current = own.filter((e) => !past(e));
  const groups = byCategory(current, month);
  const list = (rows: readonly FinanceRow[]) => rows.map((row) => <Entry key={row.id} row={row} today={today} month={month} onOpen={onOpen} />);
  if (!own.length) return <p className={cn(card, 'px-4 py-4 text-muted-foreground')}>{t(`finance.empty.${kind}`)}</p>;
  if (kind === 'budget') {
    // Bezeichnung und Kategorie sind hier dasselbe, eine Überschrift je Budget wäre doppelt
    return (
      <div className="flex flex-col gap-4">
        {current.length ? <ul className={cn(card, '[&>li:first-child]:border-t-0')}>{list(groups.flatMap((g) => g.entries))}</ul> : null}
        {over.length ? (
          <section className={card}>
            <h3 className="px-2 pt-2 pb-1 font-semibold text-muted-foreground">{t('finance.over')}</h3>
            <ul>{list(over)}</ul>
          </section>
        ) : null}
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-4">
      {groups.map((group) => (
        <section key={group.key} className={card}>
          <h3 className="flex flex-wrap items-baseline justify-between gap-x-3 px-2 pt-2 pb-1">
            <span className="min-w-0 font-semibold [overflow-wrap:anywhere]">{group.name ?? t('finance.noCategory')}</span>
            <span className="text-sm text-muted-foreground">
              <WithMoney text={t('finance.perMonth')} cents={group.sum} />
            </span>
          </h3>
          <ul>
            {group.entries.map((row) => (
              <Entry key={row.id} row={row} today={today} month={month} onOpen={onOpen} />
            ))}
          </ul>
        </section>
      ))}
      {over.length ? (
        <section className={card}>
          <h3 className="px-2 pt-2 pb-1 font-semibold text-muted-foreground">{t('finance.over')}</h3>
          <ul>
            {over.map((row) => (
              <Entry key={row.id} row={row} today={today} month={month} onOpen={onOpen} />
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

function Entry({ row, today, month, onOpen }: { row: FinanceRow; today: string; month: string; onOpen: (row: FinanceRow) => void }) {
  const ended = isOver(row, today);
  const step = currentStep(row.steps, month);
  const due = nextDue(row, today);
  const notice = noticeOf(row, today);
  // Noch nicht begonnen: Der erste Betrag steht schon da, eine Änderung wäre erst die zweite Stufe
  const starts = !activeStep(row, month) && !ended;
  const change = ended ? null : nextStep(row, starts ? step.from : month);
  const kind = row.kind === 'income' ? 'income' : 'expense';
  const details = [
    row.kind === 'budget' && step.every === 1 ? null : t(`finance.rhythm.${step.every}`),
    row.kind === 'budget' && row.category && nameKey(row.category) !== nameKey(row.title) ? row.category : null,
    ended ? t('finance.row.ended', { day: dayName(row.ends_on!, today) }) : null,
    starts ? t('finance.row.starts', { month: monthName(step.from, today) }) : null,
    due && row.kind !== 'budget' ? t(`finance.row.next.${kind}`, { day: dayName(due.day, today) }) : null,
  ].filter(Boolean);
  return (
    <li className="border-t border-border">
      <button
        type="button"
        onClick={() => onOpen(row)}
        className="flex min-h-13 w-full items-center gap-3 rounded-lg px-2 py-2 text-left transition-colors hover:bg-muted/60 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
      >
        <span className="min-w-0 flex-1">
          <span className="block [overflow-wrap:anywhere]">{row.title}</span>
          {details.length ? <span className="block text-sm text-muted-foreground">{details.join(', ')}</span> : null}
          {notice ? (
            <span className={cn('mt-0.5 flex items-center gap-1.5 text-sm', notice.soon ? 'font-medium text-prio-orange' : 'text-muted-foreground')}>
              <CalendarClock aria-hidden className="size-4 shrink-0" />
              {noticeText(notice, today)}
            </span>
          ) : null}
          {change ? (
            <span className="mt-0.5 flex items-center gap-1.5 text-sm text-muted-foreground">
              <TrendingUp aria-hidden className="size-4 shrink-0" />
              <span>
                <WithMoney text={t('finance.row.change', { month: monthName(change.from, today) })} cents={change.cents} />
                {change.every !== step.every ? `, ${t(`finance.rhythm.${change.every}`)}` : null}
              </span>
            </span>
          ) : null}
        </span>
        <span className="shrink-0 text-right">
          <span className="block font-semibold">
            <Money cents={step.cents} />
          </span>
          {step.every > 1 ? (
            <span className="block text-sm text-muted-foreground">
              <WithMoney text={t('finance.perMonth')} cents={perMonth(step)} />
            </span>
          ) : null}
        </span>
      </button>
    </li>
  );
}
