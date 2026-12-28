import { useState, type ReactNode } from 'react';
import { CalendarClock, TrendingUp } from 'lucide-react';
import { nameKey } from '@/shared/catalog/names';
import { t } from '@/shared/i18n';
import { cn } from '@/shared/lib/utils';
import { addMonths, amountIn, currentStep, isOver, missesMonth, monthOf, nextDue, nextStep, noticeOf, perMonth, type Kind } from '../data/finance';
import type { FinanceRow } from '../data/tables';
import { dayName, monthName, noticeText } from './describe';
import { Money, WithMoney } from './Money';

export const card = 'rounded-2xl border border-border bg-card px-2 py-1';

/** Eine Zeile in jeder Liste des Bereichs */
export function Row({ title, amount, sub, faint, onClick, children }: { title: string; amount: ReactNode; sub?: ReactNode; faint?: boolean; onClick: () => void; children?: ReactNode }) {
  return (
    <li className="border-t border-border first:border-t-0">
      <button
        type="button"
        onClick={onClick}
        className="flex min-h-13 w-full items-center gap-3 rounded-lg px-2 py-2 text-left transition-colors hover:bg-muted/60 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
      >
        <span className="min-w-0 flex-1">
          <span className="block [overflow-wrap:anywhere]">{title}</span>
          {children}
        </span>
        <span className="shrink-0 text-right">
          <span className={cn('block', faint ? 'text-muted-foreground' : 'font-semibold')}>{amount}</span>
          {sub ? <span className="block text-sm text-muted-foreground">{sub}</span> : null}
        </span>
      </button>
    </li>
  );
}

/** „Zusammen“ unter jeder Liste */
export const Total = ({ cents, signed, label = t('finance.together') }: { cents: number; signed?: boolean; label?: string }) => (
  <p className="flex min-h-13 items-center justify-between gap-3 border-t-2 border-input px-2 font-semibold">
    <span>{label}</span>
    <Money cents={cents} signed={signed} />
  </p>
);

export const Nothing = ({ children }: { children: ReactNode }) => <p className="px-2 py-3 text-muted-foreground">{children}</p>;

/** Knopf zum Auf- und Zuklappen unter einer Liste */
export const More = ({ open, onClick, children }: { open: boolean; onClick: () => void; children: ReactNode }) => (
  <button
    type="button"
    aria-expanded={open}
    onClick={onClick}
    className="min-h-11 self-start rounded-lg px-2 font-semibold text-primary focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
  >
    {children}
  </button>
);

/** Einnahmen, Fixkosten oder Budgets: was im gezeigten Monat zählt mit Summe, darunter anderes und Beendetes */
export function EntryList({ kind, entries, today, month, onOpen }: { kind: Kind; entries: readonly FinanceRow[]; today: string; month: string; onOpen: (row: FinanceRow) => void }) {
  const [showOver, setShowOver] = useState(false);
  const own = entries.filter((e) => e.kind === kind && !e.once_on);
  if (!own.length) return <p className={cn(card, 'px-4 py-4 text-muted-foreground')}>{t(`finance.empty.${kind}`)}</p>;
  const past = (e: FinanceRow) => e.ends_on !== null && e.ends_on < month;
  const over = own.filter(past).sort((a, b) => (a.ends_on! < b.ends_on! ? 1 : -1));
  const rows = own
    .filter((e) => !past(e))
    .map((row) => ({ row, cents: amountIn(row, month), missing: missesMonth(row, month) }))
    .sort((a, b) => Number(b.missing) - Number(a.missing) || (b.cents ?? 0) - (a.cents ?? 0) || a.row.title.localeCompare(b.row.title, 'de'));
  const counted = rows.filter((r) => r.cents !== null || r.missing);
  // Nächster Termin zuerst; was gar nicht mehr abgebucht wird, am Ende
  const others = rows
    .filter((r) => r.cents === null && !r.missing)
    .map(({ row }) => ({ row, next: nextDue(row, addMonths(month, 1)) }))
    .sort((a, b) => (a.next?.day ?? '9').localeCompare(b.next?.day ?? '9'));
  const shared = { today, month, onOpen };
  return (
    <div className="flex flex-col gap-4">
      <section className={card}>
        {counted.length ? (
          <ul>
            {counted.map(({ row, cents, missing }) => (
              <Entry key={row.id} row={row} cents={cents ?? currentStep(row.steps, month).cents} missing={missing} {...shared} />
            ))}
          </ul>
        ) : (
          <Nothing>{t(`finance.none.${kind}`, { month: monthName(month, today) })}</Nothing>
        )}
        <Total cents={rows.reduce((sum, r) => sum + (r.cents ?? 0), 0)} />
      </section>
      {others.length ? (
        <section className={card}>
          <h3 className="px-2 pt-2 pb-1 font-semibold">{t('finance.other')}</h3>
          <ul>
            {others.map(({ row, next }) => (
              <Entry key={row.id} row={row} cents={next?.cents ?? currentStep(row.steps, month).cents} other={next} {...shared} />
            ))}
          </ul>
        </section>
      ) : null}
      {over.length ? (
        <More open={showOver} onClick={() => setShowOver(!showOver)}>
          {t(showOver ? 'finance.over.hide' : 'finance.over.show')}
        </More>
      ) : null}
      {over.length && showOver ? (
        <section className={card}>
          <h3 className="px-2 pt-2 pb-1 font-semibold text-muted-foreground">{t('finance.over')}</h3>
          <ul>
            {over.map((row) => (
              <Entry key={row.id} row={row} cents={currentStep(row.steps, month).cents} ended {...shared} />
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

type EntryProps = {
  row: FinanceRow;
  cents: number;
  today: string;
  month: string;
  /** selten, aber der Monat ist nicht eingetragen */
  missing?: boolean;
  /** kommt in einem anderen Monat: der nächste Termin, null = keiner mehr */
  other?: { day: string } | null;
  ended?: boolean;
  onOpen: (row: FinanceRow) => void;
};

function Entry({ row, cents, today, month, missing, other, ended, onOpen }: EntryProps) {
  const step = currentStep(row.steps, month);
  const kind = row.kind === 'income' ? 'income' : 'expense';
  const rhythm = t(`finance.rhythm.${step.every}`);
  const over = isOver(row, today);
  const due = other !== undefined || ended || row.kind === 'budget' ? null : nextDue(row, month > today ? month : today);
  const notice = noticeOf(row, today);
  // Noch nicht begonnen: Der erste Betrag steht schon da, eine Änderung wäre erst die zweite Stufe
  const change = ended ? null : nextStep(row, step.from > month ? step.from : month);
  const otherText = other ? t('finance.row.in', { month: monthName(monthOf(other.day), today) }) : t(`finance.row.done.${kind}`);
  const details = [
    // Bei Budgets sind Bezeichnung und Kategorie meist dasselbe
    row.category && nameKey(row.category) !== nameKey(row.title) ? row.category : null,
    step.every > 1 && !missing ? rhythm : null,
    other === undefined ? null : otherText,
    over ? t('finance.row.ended', { day: dayName(row.ends_on!, today) }) : null,
    due ? t(`finance.row.next.${kind}`, { day: dayName(due.day, today) }) : null,
  ].filter(Boolean);
  return (
    <Row title={row.title} amount={<Money cents={cents} />} faint={missing || ended || other !== undefined} onClick={() => onOpen(row)}>
      {details.length ? <span className="block text-sm text-muted-foreground [overflow-wrap:anywhere]">{details.join(', ')}</span> : null}
      {missing ? <span className="block text-sm font-medium text-prio-orange">{t('finance.missing.row', { rhythm })}</span> : null}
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
    </Row>
  );
}

/** Alle „Kündbar bis“, nächste zuerst, unabhängig vom gezeigten Monat. „Zusammen“ = was sie im Schnitt je Monat kosten. */
export function NoticeList({ entries, today, onOpen }: { entries: readonly FinanceRow[]; today: string; onOpen: (row: FinanceRow) => void }) {
  const now = monthOf(today);
  const own = entries
    .filter((e) => e.kind === 'expense' && e.cancel_by && !isOver(e, today))
    .sort((a, b) => a.cancel_by!.localeCompare(b.cancel_by!) || a.title.localeCompare(b.title, 'de'));
  if (!own.length) return <p className={cn(card, 'px-4 py-4 text-muted-foreground')}>{t('finance.notices.none')}</p>;
  const cents = (e: FinanceRow) => perMonth(currentStep(e.steps, now));
  const row = (e: FinanceRow) => {
    // Ein nahes Ende verdeckt sonst die Frist; hier geht es nur um sie
    const notice = noticeOf({ cancel_by: e.cancel_by, ends_on: null }, today);
    return (
      <Row key={e.id} title={e.title} amount={<Money cents={cents(e)} />} sub={t('finance.perMonth')} faint={!notice} onClick={() => onOpen(e)}>
        <span className={cn('block text-sm', !notice || notice.soon ? 'font-medium text-prio-orange' : 'text-muted-foreground')}>
          {notice ? noticeText(notice, today, true) : t('finance.notices.past')}
        </span>
      </Row>
    );
  };
  const coming = own.filter((e) => e.cancel_by! >= today);
  const past = own.filter((e) => e.cancel_by! < today);
  return (
    <div className="flex flex-col gap-4">
      {coming.length ? (
        <section className={card}>
          <ul>{coming.map(row)}</ul>
          <Total cents={coming.reduce((sum, e) => sum + cents(e), 0)} label={t('finance.together.perMonth')} />
        </section>
      ) : null}
      {past.length ? (
        <section className={card}>
          <ul>{past.map(row)}</ul>
        </section>
      ) : null}
      {own.some((e) => currentStep(e.steps, now).every > 1) ? <p className="px-1 text-sm text-muted-foreground">{t('finance.notices.converted')}</p> : null}
    </div>
  );
}
