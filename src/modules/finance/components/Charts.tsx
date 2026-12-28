import { useId } from 'react';
import { t } from '@/shared/i18n';
import { byCategory } from '../data/finance';
import { useHiddenAmounts } from '../data/hooks';
import type { FinanceRow } from '../data/tables';
import { money } from './describe';

/** Balken je Kategorie. `max`: so viele haben Platz, der Rest steht zusammengefasst darunter. */
export function CategoryBars({ entries, month, max = Infinity }: { entries: readonly FinanceRow[]; month: string; max?: number }) {
  const groups = byCategory(entries, month);
  const most = Math.max(0, ...groups.map((g) => g.sum));
  if (!groups.length) return <p className="text-sm text-muted-foreground">{t('finance.chart.nothing')}</p>;
  return (
    <>
      <ul className="flex flex-col gap-2.5">
        {groups.slice(0, max).map((g) => (
          <li key={g.key} className="text-[15px] leading-5">
            <span className="flex items-baseline justify-between gap-3">
              <span className="min-w-0 [overflow-wrap:anywhere]">{g.name ?? t('finance.noCategory')}</span>
              <span className="shrink-0 font-semibold tabular-nums">{money(g.sum)}</span>
            </span>
            <span aria-hidden className="mt-1 block h-2.5 min-w-0.5 rounded-r bg-mod-finance" style={{ width: `${(g.sum / most) * 100}%` }} />
          </li>
        ))}
      </ul>
      {groups.length > max ? <p className="pt-2 text-sm text-muted-foreground">{t('finance.extra.more', { count: groups.length - max })}</p> : null}
    </>
  );
}

/** Fixkosten des gezeigten Monats nach Kategorie. Bei „Beträge verbergen“ fehlt es: Auch Balken verraten Verhältnisse. */
export function CategoryChart({ entries, month }: { entries: readonly FinanceRow[]; month: string }) {
  const id = useId();
  const [hidden] = useHiddenAmounts();
  if (hidden || !byCategory(entries, month).length) return null;
  return (
    <section aria-labelledby={id} className="rounded-2xl border border-border bg-card p-4">
      <h3 id={id} className="pb-3 font-semibold">
        {t('finance.chart.categories')}
      </h3>
      <CategoryBars entries={entries} month={month} />
    </section>
  );
}
