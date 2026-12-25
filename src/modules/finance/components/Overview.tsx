import { useId, useState } from 'react';
import { Link } from 'react-router';
import { CalendarClock, ChevronRight } from 'lucide-react';
import { t } from '@/shared/i18n';
import { cn } from '@/shared/lib/utils';
import { monthOf, nextDue, noticeOf, onceIn, summary } from '../data/finance';
import { useHiddenAmounts } from '../data/hooks';
import type { FinanceRow } from '../data/tables';
import { dayName, monthName, noticeText, shortMonth } from './describe';
import { Charts } from './Charts';
import { Money } from './Money';
import type { View } from './views';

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

/** Fristen und Enden, die bald kommen, nächste zuerst */
export const soonNotices = (entries: readonly FinanceRow[], today: string) =>
  entries
    .flatMap((entry) => {
      const notice = noticeOf(entry, today);
      return notice?.soon ? [{ entry, notice }] : [];
    })
    .sort((a, b) => a.notice.days - b.notice.days);

/** „1 Einnahme, 2 Ausgaben“ */
function onceText(entries: readonly FinanceRow[], month: string): string {
  const parts = (['income', 'expense'] as const).flatMap((kind) => {
    const count = entries.filter((e) => e.kind === kind && onceIn(e, month)).length;
    const [one = '', many = ''] = t(`finance.once.count.${kind}`).split('|');
    return count ? [count === 1 ? one : many.replace('{count}', String(count))] : [];
  });
  return parts.join(', ') || t('finance.once.none');
}

/** „Frei verfügbar“, bald ablaufende Fristen, nächste Abbuchungen und Diagramme eines Topfes */
export function Overview({
  entries,
  today,
  linkTo,
  active,
  onOpen,
}: {
  entries: readonly FinanceRow[];
  today: string;
  linkTo: (view: View) => string;
  /** auf breiten Bildschirmen steht diese Liste gerade daneben */
  active: View | null;
  onOpen: (row: FinanceRow) => void;
}) {
  const [amountsHidden] = useHiddenAmounts();
  const [all, setAll] = useState(false);
  const titleId = useId();
  const month = monthOf(today);
  const { income, fixed, budgets, once, free } = summary(entries, month);
  // Der ganze Balken ist, was hereinkommt; geht mehr ab, füllen ihn die Abgänge
  const received = income + Math.max(0, once);
  const parts = [
    { name: t('finance.expense'), cents: fixed, className: 'bg-mod-finance' },
    { name: t('finance.budget'), cents: budgets, className: 'bg-mod-finance/65' },
    { name: t('finance.once'), cents: Math.max(0, -once), className: 'bg-mod-finance/35' },
  ].filter((p) => p.cents > 0);
  const whole = Math.max(received, parts.reduce((sum, p) => sum + p.cents, 0));
  // Budgets und Einmaliges sind freiwillig: Ohne Einträge fehlen ihre Zeilen
  const rows = [
    { view: 'income', cents: income, swatch: 'border-2 border-muted-foreground' },
    { view: 'expense', cents: -fixed, swatch: 'bg-mod-finance' },
    ...(entries.some((e) => e.kind === 'budget') ? [{ view: 'budget', cents: -budgets, swatch: 'bg-mod-finance/65' } as const] : []),
    ...(entries.some((e) => e.once_on) ? [{ view: 'once', cents: once, swatch: 'bg-mod-finance/35' } as const] : []),
  ] as const;
  const rowHint = (view: View) => {
    if (view === 'budget') return t('finance.budget.fixed');
    if (view === 'once') return onceText(entries, month);
    return entries.some((e) => e.kind === view && !e.once_on && e.steps.some((s) => s.every > 1)) ? t('finance.converted') : null;
  };
  const notices = soonNotices(entries, today);
  const next = upcoming(entries, today);

  return (
    <div className="flex flex-col gap-4">
      <section aria-labelledby={titleId} className="rounded-2xl border border-border bg-card p-2">
        <div className="px-2 pt-2 pb-3">
          <h2 id={titleId} className="font-medium text-muted-foreground">
            {t('finance.free', { month: monthName(month, today) })}
          </h2>
          <p className={cn('text-[38px] leading-tight font-bold tracking-[-0.02em]', free < 0 && !amountsHidden && 'text-destructive')}>
            <Money cents={free} />
          </p>
          {income === 0 && fixed + budgets > 0 && !entries.some((e) => e.kind === 'income' && onceIn(e, month)) ? <p className="pt-1 text-sm text-muted-foreground">{t('finance.income.none')}</p> : null}
          {received > 0 && !amountsHidden ? (
            <div
              role="img"
              aria-label={t('finance.bar', { parts: parts.map((p) => t('finance.bar.part', { name: p.name, percent: Math.round((p.cents / received) * 100) })).join(', ') || t('finance.chart.nothing') })}
              className="mt-3 flex h-4 gap-0.5 overflow-hidden rounded-md"
            >
              {parts.map((p) => (
                <span key={p.name} className={p.className} style={{ width: `${(p.cents / whole) * 100}%` }} />
              ))}
              {free > 0 ? <span className="flex-1 bg-muted" /> : null}
            </div>
          ) : null}
        </div>
        {rows.map(({ view, cents, swatch }) => (
          <Link key={view} to={linkTo(view)} aria-current={active === view ? 'true' : undefined} className={cn(row, 'border-t border-border', active === view && 'bg-muted/60')}>
            <span aria-hidden className={cn('size-3 shrink-0 rounded', swatch)} />
            <span className="min-w-0 flex-1">
              <span className="block">{t(`finance.${view}`)}</span>
              {rowHint(view) ? <span className="block text-sm text-muted-foreground">{rowHint(view)}</span> : null}
            </span>
            <span className="font-semibold">
              <Money cents={cents || 0} signed={view === 'once'} />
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
      <Charts entries={entries} today={today} onOpen={onOpen} />
    </div>
  );
}
