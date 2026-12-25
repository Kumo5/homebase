import { useId, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { t } from '@/shared/i18n';
import { formatNumber } from '@/shared/i18n/format';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import { addMonths, axisOf, byCategory, monthOf, yearOf } from '../data/finance';
import { useHiddenAmounts } from '../data/hooks';
import type { FinanceRow } from '../data/tables';
import { money, monthName, shortMonth } from './describe';

const card = 'rounded-2xl border border-border bg-card p-4';
/** Einmaliges: hellerer Ton derselben Farbe, dazu Legende und Zahlen darunter */
const light = 'bg-mod-finance/45';
const PLOT_PX = 170;
/** So weit nach vorn lässt sich blättern: Änderungen kann man bis zu zwei Jahre im Voraus eintragen */
const AHEAD = 12;

/** Die beiden Diagramme eines Topfes. Bei „Beträge verbergen“ gibt es sie nicht: Auch Balken verraten Verhältnisse. */
export function Charts({ entries, today, onOpen }: { entries: readonly FinanceRow[]; today: string; onOpen: (row: FinanceRow) => void }) {
  const [hidden] = useHiddenAmounts();
  if (hidden || !entries.some((e) => e.kind === 'expense')) return null;
  return (
    <>
      <CategoryChart entries={entries} month={monthOf(today)} />
      <YearChart entries={entries} today={today} onOpen={onOpen} />
    </>
  );
}

function CategoryChart({ entries, month }: { entries: readonly FinanceRow[]; month: string }) {
  const id = useId();
  const groups = byCategory(entries.filter((e) => e.kind === 'expense' && !e.once_on), month).filter((g) => g.sum > 0);
  const max = Math.max(0, ...groups.map((g) => g.sum));
  if (!groups.length) return null;
  return (
    <section aria-labelledby={id} className={card}>
      <h2 id={id} className="font-semibold">
        {t('finance.chart.categories')}
      </h2>
      <p className="text-sm text-muted-foreground">{t('finance.chart.categories.hint')}</p>
      <ul className="mt-3 flex flex-col gap-2.5">
        {groups.map((g) => (
          <li key={g.key} className="text-[15px]">
            <span className="flex items-baseline justify-between gap-3">
              <span className="min-w-0 [overflow-wrap:anywhere]">{g.name ?? t('finance.noCategory')}</span>
              <span className="shrink-0 font-semibold tabular-nums">{money(g.sum)}</span>
            </span>
            <span aria-hidden className="mt-1 block h-2.5 min-w-0.5 rounded-r bg-mod-finance" style={{ width: `${(g.sum / max) * 100}%` }} />
          </li>
        ))}
      </ul>
    </section>
  );
}

function AxisLines({ lines, top }: { lines: readonly number[]; top: number }) {
  return lines.map((value) => (
    <span key={value} className="absolute inset-x-0 border-t border-border" style={{ bottom: `${(value / top) * 100}%` }}>
      <span className="absolute -top-2 right-full pr-1.5 text-xs leading-4 whitespace-nowrap text-muted-foreground tabular-nums">{formatNumber(value / 100)}</span>
    </span>
  ));
}

/** Fixkosten, darauf Einmaliges */
const MonthBar = ({ fixed, once, top }: { fixed: number; once: number; top: number }) => (
  <>
    {once ? <span className={cn('min-h-0.5 w-3/5 max-w-6 rounded-t', light)} style={{ height: `${(once / top) * 100}%` }} /> : null}
    {fixed ? <span className={cn('min-h-0.5 w-3/5 max-w-6 bg-mod-finance', !once && 'rounded-t')} style={{ height: `${(fixed / top) * 100}%` }} /> : null}
  </>
);

/** Kleines Diagramm in der großen Kachel: Ausgaben dieses und der nächsten elf Monate, nur zum Ansehen. Füllt die Höhe. */
export function TileChart({ entries, today, className }: { entries: readonly FinanceRow[]; today: string; className?: string }) {
  const { months, undated } = yearOf(entries, monthOf(today));
  const { top, lines } = axisOf(Math.max(...months.map((m) => m.fixed + m.once)));
  const text = (m: (typeof months)[number]) => t('finance.chart.month', { month: monthName(m.month, today, true), amount: money(m.fixed + m.once) });
  return (
    <>
      <div className="flex shrink-0 flex-wrap justify-between gap-x-4 pt-3 pb-3.5 text-sm">
        <h3 className="font-semibold">{t('finance.tile.chart')}</h3>
        {months.some((m) => m.once) ? (
          <p className="flex items-center gap-1.5 text-muted-foreground">
            <span aria-hidden className={cn('size-3 rounded', light)} />
            {t('finance.chart.once')}
          </p>
        ) : null}
      </div>
      <div role="img" aria-label={`${t('finance.tile.chart')}. ${months.map(text).join(', ')}`} className={cn('flex flex-col', className)}>
        <div className="relative ml-11 flex min-h-0 flex-1 border-b border-input">
          <AxisLines lines={lines} top={top} />
          {months.map((m) => (
            <span key={m.month} title={text(m)} className="relative flex min-w-0 flex-1 flex-col items-center justify-end gap-0.5 hover:bg-muted/50">
              <MonthBar fixed={m.fixed} once={m.once} top={top} />
            </span>
          ))}
        </div>
        <div className="ml-11 flex">
          {months.map((m) => (
            <span key={m.month} className="min-w-0 flex-1 pt-1 text-center text-[11px] leading-4 text-muted-foreground">
              {shortMonth(m.month).slice(0, 3)}
            </span>
          ))}
        </div>
      </div>
      {undated.length ? (
        <p className="shrink-0 truncate pb-1 text-sm text-muted-foreground">{t('finance.tile.undated', { names: undated.map((e) => e.title).join(', ') })}</p>
      ) : null}
    </>
  );
}

function YearChart({ entries, today, onOpen }: { entries: readonly FinanceRow[]; today: string; onOpen: (row: FinanceRow) => void }) {
  const id = useId();
  const now = monthOf(today);
  const [first, setFirst] = useState(now);
  const [chosen, setChosen] = useState(now);
  const { months, undated } = yearOf(entries, first);
  const last = months[11]!.month;
  const max = Math.max(...months.map((m) => m.fixed + m.once));
  const { top, lines } = axisOf(max);
  const average = Math.round(months.reduce((sum, m) => sum + m.fixed, 0) / 12);
  const shown = months.find((m) => m.month === chosen) ?? months[0]!;
  const expenses = entries.filter((e) => e.kind === 'expense');
  const hasOnce = months.some((m) => m.once);
  const earliest = expenses.map((e) => (e.once_on ? monthOf(e.once_on) : e.steps[0]!.from)).sort()[0]!;
  const page = (by: number) => {
    const next = addMonths(first, by);
    setFirst(next);
    // Zurück beim heutigen Monat steht wieder er vorn, sonst der erste
    setChosen(next <= now && addMonths(next, 11) >= now ? now : next);
  };
  const label = (month: string) => `${shortMonth(month)} ${month.slice(0, 4)}`;

  return (
    <section aria-labelledby={id} className={card}>
      <h2 id={id} className="font-semibold">
        {t('finance.chart.year')}
      </h2>
      <p className="text-sm text-muted-foreground">{t('finance.chart.year.hint')}</p>
      <div className="mt-1 -mx-2 flex items-center justify-between">
        <Button variant="ghost" size="icon" className="text-muted-foreground" disabled={earliest >= first} aria-label={t('finance.chart.back')} title={t('finance.chart.back')} onClick={() => page(-12)}>
          <ChevronLeft aria-hidden />
        </Button>
        <p aria-live="polite" className="text-[15px] font-semibold">
          {t('finance.chart.range', { from: label(first), to: label(last) })}
        </p>
        <Button variant="ghost" size="icon" className="text-muted-foreground" disabled={first >= addMonths(now, AHEAD)} aria-label={t('finance.chart.forward')} title={t('finance.chart.forward')} onClick={() => page(12)}>
          <ChevronRight aria-hidden />
        </Button>
      </div>

      <div className="relative mt-3 pl-11">
        <div aria-hidden className="absolute inset-x-0 top-0 left-11" style={{ height: PLOT_PX }}>
          <AxisLines lines={lines} top={top} />
        </div>
        <div role="group" aria-label={t('finance.chart.year')} className="relative flex">
          {months.map((m) => {
            const on = m === shown;
            return (
              <button
                key={m.month}
                type="button"
                aria-pressed={on}
                aria-label={t('finance.chart.month', { month: monthName(m.month, today, true), amount: money(m.fixed + m.once) })}
                onClick={() => setChosen(m.month)}
                className={cn(
                  'min-w-0 flex-1 rounded-lg pb-1.5 transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none',
                  on ? 'bg-muted' : 'hover:bg-muted/50',
                )}
              >
                <span className="flex flex-col items-center justify-end gap-0.5 border-b border-input" style={{ height: PLOT_PX }}>
                  <MonthBar fixed={m.fixed} once={m.once} top={top} />
                </span>
                <span className={cn('block pt-1 text-center text-[11px] leading-4', on ? 'font-bold' : 'text-muted-foreground')}>{shortMonth(m.month).slice(0, 3)}</span>
              </button>
            );
          })}
        </div>
        {average ? (
          <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 left-11" style={{ height: PLOT_PX }}>
            <span className="absolute inset-x-0 border-t-[1.5px] border-dashed border-foreground/60" style={{ bottom: `${(average / top) * 100}%` }} />
          </div>
        ) : null}
      </div>

      <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
        <li className="flex items-center gap-1.5">
          <span aria-hidden className="size-3 rounded bg-mod-finance" />
          {t('finance.expense')}
        </li>
        {hasOnce ? (
          <li className="flex items-center gap-1.5">
            <span aria-hidden className={cn('size-3 rounded', light)} />
            {t('finance.chart.once')}
          </li>
        ) : null}
        {average ? (
          <li className="flex items-center gap-1.5">
            <span aria-hidden className="w-4 shrink-0 border-t-[1.5px] border-dashed border-foreground/60" />
            <span>
              {t('finance.chart.average')} <span className="whitespace-nowrap tabular-nums">{money(average)}</span>
            </span>
          </li>
        ) : null}
      </ul>

      <div aria-live="polite" className="mt-3 border-t border-border pt-3">
        <p className="flex justify-between gap-3 font-semibold">
          <span>{monthName(shown.month, today, true)}</span>
          <span className="tabular-nums">{money(shown.fixed + shown.once)}</span>
        </p>
        {shown.special.length ? (
          <ul>
            {shown.special.map(({ entry, cents }) => (
              <li key={entry.id} className="flex justify-between gap-3 pt-1 text-[15px] text-muted-foreground">
                <span className="min-w-0 [overflow-wrap:anywhere]">{t(entry.once_on ? 'finance.chart.special.once' : 'finance.chart.special.regular', { title: entry.title })}</span>
                <span className="shrink-0 tabular-nums">{money(cents)}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="pt-1 text-[15px] text-muted-foreground">{t(shown.fixed ? 'finance.chart.usual' : 'finance.chart.nothing')}</p>
        )}
      </div>

      {undated.length ? (
        <div className="mt-3 border-t border-border pt-3 text-[15px] text-muted-foreground">
          <p>{t('finance.chart.undated')}</p>
          <ul>
            {undated.map((entry) => (
              <li key={entry.id}>
                <button
                  type="button"
                  onClick={() => onOpen(entry)}
                  className="flex min-h-11 w-full items-center justify-between gap-3 rounded-lg text-left font-medium text-primary focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
                >
                  <span className="min-w-0 [overflow-wrap:anywhere]">{entry.title}</span>
                  <ChevronRight aria-hidden className="size-5 shrink-0 text-muted-foreground" />
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
