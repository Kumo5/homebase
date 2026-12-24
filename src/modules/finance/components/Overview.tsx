import { useId, useState } from 'react';
import { Link } from 'react-router';
import { CalendarClock, ChevronRight } from 'lucide-react';
import { t } from '@/shared/i18n';
import { cn } from '@/shared/lib/utils';
import { monthOf, nextDue, noticeOf, summary, type Kind } from '../data/finance';
import { useHiddenAmounts } from '../data/hooks';
import type { FinanceRow } from '../data/tables';
import { dayName, monthName, noticeText, shortMonth } from './describe';
import { Money } from './Money';

const row =
  'flex min-h-13 w-full items-center gap-3 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-muted/60 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none';
const NEXT = 3;

export const upcoming = (entries: readonly FinanceRow[], today: string) =>
  entries
    .flatMap((entry) => {
      const due = entry.kind === 'expense' ? nextDue(entry, today) : null;
      return due ? [{ entry, ...due }] : [];
    })
    .sort((a, b) => (a.day === b.day ? a.entry.title.localeCompare(b.entry.title, 'de') : a.day < b.day ? -1 : 1));

/** „Frei verfügbar“, bald ablaufende Fristen und nächste Abbuchungen eines Topfes */
export function Overview({
  entries,
  today,
  linkTo,
  active,
  onOpen,
}: {
  entries: readonly FinanceRow[];
  today: string;
  linkTo: (kind: Kind) => string;
  /** auf breiten Bildschirmen steht diese Liste gerade daneben */
  active: Kind | null;
  onOpen: (row: FinanceRow) => void;
}) {
  const [amountsHidden] = useHiddenAmounts();
  const [all, setAll] = useState(false);
  const titleId = useId();
  const { income, fixed, free } = summary(entries, monthOf(today));
  const share = income > 0 ? Math.min(100, (fixed / income) * 100) : 0;
  const notices = entries
    .flatMap((entry) => {
      const notice = noticeOf(entry, today);
      return notice?.soon ? [{ entry, notice }] : [];
    })
    .sort((a, b) => a.notice.days - b.notice.days);
  const next = upcoming(entries, today);

  return (
    <div className="flex flex-col gap-4">
      <section aria-labelledby={titleId} className="rounded-2xl border border-border bg-card p-2">
        <div className="px-2 pt-2 pb-3">
          <h2 id={titleId} className="font-medium text-muted-foreground">
            {t('finance.free', { month: monthName(monthOf(today), today) })}
          </h2>
          <p className={cn('text-[38px] leading-tight font-bold tracking-[-0.02em]', free < 0 && !amountsHidden && 'text-destructive')}>
            <Money cents={free} />
          </p>
          {income === 0 && fixed > 0 ? <p className="pt-1 text-sm text-muted-foreground">{t('finance.income.none')}</p> : null}
          {income > 0 && !amountsHidden ? (
            <div role="img" aria-label={t('finance.bar', { percent: Math.round((fixed / income) * 100) })} className="mt-3 flex h-4 gap-0.5 overflow-hidden rounded-md">
              {share > 0 ? <span className="bg-mod-finance" style={{ width: `${share}%` }} /> : null}
              <span className="flex-1 bg-muted" />
            </div>
          ) : null}
        </div>
        {(['income', 'expense'] as const).map((kind) => (
          <Link key={kind} to={linkTo(kind)} aria-current={active === kind ? 'true' : undefined} className={cn(row, 'border-t border-border', active === kind && 'bg-muted/60')}>
            <span aria-hidden className={cn('size-3 shrink-0 rounded', kind === 'expense' ? 'bg-mod-finance' : 'border-2 border-muted-foreground')} />
            <span className="min-w-0 flex-1">
              <span className="block">{t(`finance.${kind}`)}</span>
              {entries.some((e) => e.kind === kind && e.steps.some((s) => s.every > 1)) ? (
                <span className="block text-sm text-muted-foreground">{t('finance.converted')}</span>
              ) : null}
            </span>
            <span className="font-semibold">
              <Money cents={kind === 'income' ? income : fixed ? -fixed : 0} />
            </span>
            <ChevronRight aria-hidden className="size-5 text-muted-foreground" />
          </Link>
        ))}
      </section>

      {notices.map(({ entry, notice }) => (
        <button key={entry.id} type="button" onClick={() => onOpen(entry)} className={cn(row, 'rounded-2xl border border-prio-orange/45 bg-card px-4 py-2')}>
          <CalendarClock aria-hidden className="size-5 shrink-0 text-prio-orange" />
          <span className="min-w-0 flex-1">
            <span className="block font-semibold [overflow-wrap:anywhere]">{entry.title}</span>
            <span className="block text-sm text-muted-foreground">{noticeText(notice, today, true)}</span>
          </span>
          <ChevronRight aria-hidden className="size-5 shrink-0 text-muted-foreground" />
        </button>
      ))}

      {next.length ? (
        <section aria-label={t('finance.next.expense')} className="rounded-2xl border border-border bg-card p-2">
          <h2 className="px-2 pt-1 pb-2 font-semibold">{t('finance.next.expense')}</h2>
          <ul>
            {(all ? next : next.slice(0, NEXT)).map(({ entry, day, cents }) => (
              <li key={entry.id} className="border-t border-border">
                <button type="button" onClick={() => onOpen(entry)} className={row}>
                  <span aria-hidden className="w-9 shrink-0 text-center text-xs leading-tight text-muted-foreground">
                    <span className="block text-lg leading-tight font-semibold text-foreground">{Number(day.slice(8))}</span>
                    {shortMonth(day)}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="sr-only">{dayName(day, today)}: </span>
                    <span className="block [overflow-wrap:anywhere]">{entry.title}</span>
                  </span>
                  <span className="font-semibold">
                    <Money cents={cents} />
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {next.length > NEXT ? (
            <button type="button" aria-expanded={all} onClick={() => setAll(!all)} className={cn(row, 'min-h-11 border-t border-border font-semibold text-primary')}>
              {t(all ? 'finance.next.less' : 'finance.next.all')}
            </button>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
