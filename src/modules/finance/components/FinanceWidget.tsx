import { useMemo } from 'react';
import { t } from '@/shared/i18n';
import { useLayout } from '@/shared/modules/LayoutProvider';
import { useToday } from '@/shared/lib/useToday';
import { TileLock } from '@/shared/ui/home-tile';
import type { WidgetProps } from '@/shared/modules/types';
import { WidgetList, WidgetNote } from '@/shared/ui/home-widget';
import { frontPot, monthOf, upcoming } from '../data/finance';
import { useFinance, useHiddenAmounts } from '../data/hooks';
import { CategoryBars } from './Charts';
import { dayName, money, monthName } from './describe';
import { Money } from './Money';

/**
 * Widget „Finanzen“: nur, was frei verfügbar ist; bewusst keine Abbuchungen. Die gibt es erst ab Breit, in Groß dazu das Diagramm. „Beträge
 * verbergen“ gilt auch hier.
 */
export default function FinanceWidget({ size }: WidgetProps) {
  const data = useFinance();
  const today = useToday();
  const [amountsHidden] = useHiddenAmounts();
  const withBudgets = useLayout().layout.financeBudgets;
  const month = monthOf(today);
  const pot = useMemo(() => data && frontPot(data, month, withBudgets), [data, month, withBudgets]);
  const debits = useMemo(
    () => pot && upcoming(pot.main, today).map(({ entry, day, cents }) => ({ key: entry.id, text: entry.title, sub: [dayName(day, today), !amountsHidden && money(cents)].filter(Boolean).join(', ') })),
    [pot, today, amountsHidden],
  );
  if (!pot || !debits) return null;
  const { main, isPrivate, isShared, free } = pot;
  const leavesOut = !withBudgets && main.some((e) => e.kind === 'budget');
  if (!main.length) return <WidgetNote>{t('finance.tile.none')}</WidgetNote>;
  const front = (
    <div className={size === 'widget' ? 'flex min-h-0 flex-1 flex-col justify-center gap-1' : 'flex min-w-0 flex-col gap-1'}>
      <p className="text-sm text-muted-foreground">
        {t(isShared ? (leavesOut ? 'finance.tile.householdNoBudgets' : 'finance.tile.household') : leavesOut ? 'finance.free.noBudgets' : 'finance.free', { month: monthName(month, today) })}
        {isPrivate ? <span className="sr-only">, {t('finance.pot.private')}</span> : null}
      </p>
      <p className="text-[22px] leading-7 font-bold tracking-[-0.02em] [overflow-wrap:anywhere]">
        <Money cents={free} />
      </p>
      {isPrivate ? (
        <span aria-hidden className="pt-1">
          <TileLock label="" />
        </span>
      ) : null}
    </div>
  );
  if (size === 'widget') return front;
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-5 pt-1">
      <div className="grid min-h-0 flex-1 grid-cols-2 gap-x-4 sm:gap-x-8">
        {front}
        <div className="flex min-h-0 min-w-0 flex-col gap-2">
          <p className="text-sm font-semibold text-muted-foreground">{t('finance.next.expense')}</p>
          <WidgetList items={debits} empty={t('finance.tile.noDebits')} />
        </div>
      </div>
      {size === 'large' ? (
        <div className="shrink-0 border-t border-border">
          <h3 className="pt-4 pb-3 text-sm font-semibold text-muted-foreground">{t('finance.chart.categories')}</h3>
          {amountsHidden ? <WidgetNote>{t('finance.tile.chartHidden')}</WidgetNote> : <CategoryBars entries={main} month={month} max={3} />}
        </div>
      ) : null}
    </div>
  );
}
