import { useId, useState, type ReactNode } from 'react';
import { CalendarClock, CalendarDays, ChevronDown, ChevronLeft, ChevronRight, CircleAlert, PiggyBank, Plus, type LucideIcon } from 'lucide-react';
import { t } from '@/shared/i18n';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import { Switch } from '@/shared/ui/switch';
import { addMonths, amountIn, currentStep, missesMonth, monthOf, onceIn, reserveOf, soonNotices, summary } from '../data/finance';
import { useHiddenAmounts } from '../data/hooks';
import type { FinanceRow } from '../data/tables';
import { monthName, noticeText } from './describe';
import { Money, WithMoney } from './Money';

/** So weit lässt sich nach vorn blättern; so weit im Voraus lassen sich auch Beträge ändern */
const MONTHS_AHEAD = 24;
const NAMES = 2;

export function MonthSwitch({ month, today, onChange }: { month: string; today: string; onChange: (month: string) => void }) {
  const now = monthOf(today);
  const arrow = (by: number, disabled: boolean, label: string, Icon: LucideIcon) => (
    <Button variant="outline" size="icon" disabled={disabled} aria-label={label} title={label} onClick={() => onChange(addMonths(month, by))}>
      <Icon aria-hidden />
    </Button>
  );
  return (
    <div className="flex items-center gap-2">
      {arrow(-1, month <= now, t('finance.month.back'), ChevronLeft)}
      <button
        type="button"
        title={t('finance.month.now')}
        onClick={() => onChange(now)}
        className="min-h-11 flex-1 rounded-lg text-lg font-semibold focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
      >
        <span aria-live="polite">{monthName(month, today)}</span>
      </button>
      {arrow(1, month >= addMonths(now, MONTHS_AHEAD), t('finance.month.forward'), ChevronRight)}
    </div>
  );
}

const infoRow = 'flex min-h-11 w-full items-center gap-3 rounded-lg px-2 py-1.5 text-left text-[15px]';
const tappable = 'transition-colors hover:bg-muted/60 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none';

function InfoLine({ icon: Icon, soon, onClick, children }: { icon: LucideIcon; soon?: boolean; onClick?: () => void; children: ReactNode }) {
  const content = (
    <>
      <Icon aria-hidden className={cn('size-5 shrink-0', soon ? 'text-prio-orange' : 'text-mod-finance')} />
      <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{children}</span>
      {onClick ? <ChevronRight aria-hidden className="size-5 shrink-0 text-muted-foreground" /> : null}
    </>
  );
  return onClick ? (
    <button type="button" onClick={onClick} className={cn(infoRow, tappable, soon && 'font-medium text-prio-orange')}>
      {content}
    </button>
  ) : (
    <p className={infoRow}>{content}</p>
  );
}

/** „Diesen Monat zusätzlich: Autoversicherung 540,00 €, Rundfunk 55,08 € und 2 weitere“ */
function Extra({ kind, entries, month, today }: { kind: 'income' | 'expense'; entries: readonly FinanceRow[]; month: string; today: string }) {
  const rare = entries
    .flatMap((entry) => {
      const cents = entry.kind === kind && !entry.once_on && currentStep(entry.steps, month).every > 1 ? amountIn(entry, month) : null;
      return cents ? [{ entry, cents }] : [];
    })
    .sort((a, b) => b.cents - a.cents);
  if (!rare.length) return null;
  const now = month === monthOf(today);
  const name = { month: monthName(month, month) };
  return (
    <InfoLine icon={kind === 'income' ? Plus : CalendarDays}>
      {kind === 'income' ? t(now ? 'finance.extra.incomeNow' : 'finance.extra.incomeLater', name) : t(now ? 'finance.extra.now' : 'finance.extra.later', name)}
      {rare.slice(0, NAMES).map(({ entry, cents }, i) => (
        <span key={entry.id}>
          {i ? ', ' : ' '}
          {entry.title} <Money cents={cents} />
        </span>
      ))}
      {rare.length > NAMES ? ` ${t('finance.extra.more', { count: rare.length - NAMES })}` : null}
    </InfoLine>
  );
}

/** „Monatlich zurücklegen“ (Wunsch vom 2026-12-28): Antippen erklärt, was das heißt */
function Reserve({ entries, month }: { entries: readonly FinanceRow[]; month: string }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const { cents, entries: rare } = reserveOf(entries, month);
  if (!cents) return null;
  const [a = '', b = ''] = rare.map((e) => e.title);
  return (
    <div>
      <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)} className={cn(infoRow, tappable)}>
        <PiggyBank aria-hidden className="size-5 shrink-0 text-mod-finance" />
        <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
          <span className="block">
            <WithMoney text={t('finance.reserve')} cents={cents} />
          </span>
          <span className="block text-sm text-muted-foreground">{t(rare.length > 2 ? 'finance.reserve.many' : rare.length === 2 ? 'finance.reserve.two' : 'finance.reserve.one', { a, b })}</span>
        </span>
        <ChevronDown aria-hidden className={cn('size-5 shrink-0 text-muted-foreground transition-transform', open && 'rotate-180')} />
      </button>
      <p id={id} hidden={!open} className="pr-2 pb-2 pl-10 text-sm text-muted-foreground">
        {t('finance.reserve.explain')}
      </p>
    </div>
  );
}

/** „Frei verfügbar“ im gezeigten Monat, die Summen und was an diesem Monat besonders ist. Immer nur ein Topf. */
export function Overview({
  entries,
  today,
  month,
  withBudgets,
  onBudgets,
  onOpen,
}: {
  entries: readonly FinanceRow[];
  today: string;
  month: string;
  withBudgets: boolean;
  onBudgets: (on: boolean) => void;
  onOpen: (row: FinanceRow) => void;
}) {
  const [amountsHidden] = useHiddenAmounts();
  const id = useId();
  const { income, fixed, budgets, once, free } = summary(entries, month, withBudgets);
  const missing = entries.filter((e) => missesMonth(e, month));
  const notices = month === monthOf(today) ? soonNotices(entries, today) : [];
  const row = 'flex min-h-8 items-center justify-between gap-3';
  return (
    <section aria-labelledby={id} className="rounded-2xl border border-border bg-card p-2">
      <div className="px-2 pt-2 pb-3">
        <h2 id={id} className="font-medium text-muted-foreground">
          {t('finance.free.title')}
        </h2>
        <p aria-live="polite" className={cn('text-[38px] leading-tight font-bold tracking-[-0.02em]', free < 0 && !amountsHidden && 'text-destructive')}>
          <Money cents={free} />
        </p>
        {income === 0 && fixed + budgets > 0 && !entries.some((e) => e.kind === 'income') ? <p className="pt-1 text-sm text-muted-foreground">{t('finance.income.none')}</p> : null}
        <dl className="mt-3 flex flex-col gap-1 border-t border-border pt-3">
          <div className={row}>
            <dt>{t('finance.income')}</dt>
            <dd className="font-semibold">
              <Money cents={income} />
            </dd>
          </div>
          <div className={row}>
            <dt>{t('finance.expense')}</dt>
            <dd className="font-semibold">
              <Money cents={-fixed || 0} />
            </dd>
          </div>
          {/* Budgets und Einmaliges sind freiwillig: Ohne Einträge fehlen ihre Zeilen */}
          {entries.some((e) => e.kind === 'budget') ? (
            <div className={row}>
              <dt className="flex items-center gap-1">
                {t('finance.budget')}
                <Switch checked={withBudgets} onCheckedChange={onBudgets} aria-label={t('finance.budgets.count')} />
              </dt>
              <dd className={cn('text-right', withBudgets ? 'font-semibold' : 'text-muted-foreground')}>
                <Money cents={-budgets || 0} />
                {withBudgets ? null : <span className="block text-sm">{t('finance.budgets.off')}</span>}
              </dd>
            </div>
          ) : null}
          {entries.some((e) => onceIn(e, month)) ? (
            <div className={row}>
              <dt>{t('finance.once')}</dt>
              <dd className="font-semibold">
                <Money cents={once} signed />
              </dd>
            </div>
          ) : null}
        </dl>
      </div>
      <div className="border-t border-border pt-1 empty:hidden">
        <Extra kind="expense" entries={entries} month={month} today={today} />
        <Extra kind="income" entries={entries} month={month} today={today} />
        {missing[0] ? (
          <InfoLine icon={CircleAlert} soon onClick={() => onOpen(missing[0]!)}>
            {t(missing.length > 1 ? 'finance.missing.many' : 'finance.missing.one', { title: missing[0].title, count: missing.length })}
          </InfoLine>
        ) : null}
        {notices.map(({ entry, notice }) => (
          <InfoLine key={entry.id} icon={CalendarClock} soon onClick={() => onOpen(entry)}>
            {entry.title}: {noticeText(notice, today, true)}
          </InfoLine>
        ))}
        <Reserve entries={entries} month={month} />
      </div>
    </section>
  );
}
