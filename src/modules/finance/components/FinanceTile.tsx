import { CalendarClock, Plus, Wallet } from 'lucide-react';
import { t } from '@/shared/i18n';
import { useLayout } from '@/shared/modules/LayoutProvider';
import { useToday } from '@/shared/lib/useToday';
import type { TileProps } from '@/shared/modules/types';
import { HomeTileSkeleton, TileAction, TileFrame, TileLink, TileList, TileLock, TileNote, TileText } from '@/shared/ui/home-tile';
import { frontPot, monthOf, soonNotices, summary, upcoming } from '../data/finance';
import { useFinance, useHiddenAmounts } from '../data/hooks';
import type { FinanceRow } from '../data/tables';
import { CategoryBars } from './Charts';
import { dayName, monthName, noticeText } from './describe';
import { Money } from './Money';

/**
 * Kachel „Finanzen“: was im eigenen Topf frei ist; der gemeinsame nur als eine Zeile, nie vermischt. Klein zeigt bewusst keine Abbuchungen (Wunsch
 * vom 2026-12-26, ein Bildschirm ist für alle zu sehen). Breit: dazu die nächsten Abbuchungen und bald ablaufende Fristen. Groß: dazu Einnahmen, Ausgaben und ein Diagramm, alles aus demselben Topf wie oben.
 */
export default function FinanceTile({ size }: TileProps) {
  const data = useFinance();
  const today = useToday();
  const [amountsHidden] = useHiddenAmounts();
  const withBudgets = useLayout().layout.financeBudgets;
  if (!data) return <HomeTileSkeleton size={size} />;
  const month = monthOf(today);
  const { main, own, shared, isPrivate, isShared, free } = frontPot(data, month, withBudgets);
  const address = `/finanzen${isShared ? '?topf=alle' : ''}`;
  const leavesOut = (pot: typeof main) => !withBudgets && pot.some((e) => e.kind === 'budget');
  const sharedLabel = leavesOut(shared) ? 'finance.tile.householdNoBudgets' : 'finance.tile.household';
  const names = { month: monthName(month, today) };

  const lead = main.length
    ? [
        <TileLink key="free" to={address}>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm leading-[18px] text-muted-foreground">{t(isShared ? sharedLabel : leavesOut(main) ? 'finance.free.noBudgets' : 'finance.free', names)}</span>
            <span className="block text-[21px] leading-[25px] font-bold tracking-[-0.02em]">
              <Money cents={free} />
            </span>
          </span>
          {isPrivate ? <TileLock label={t('finance.pot.private')} /> : null}
        </TileLink>,
        ...(own.length && shared.length
          ? [
              <TileLink key="shared" to="/finanzen?topf=alle">
                <TileText>{t(sharedLabel, names)}</TileText>
                <Money cents={summary(shared, month, withBudgets).free} />
              </TileLink>,
            ]
          : []),
      ]
    : [];

  const head = {
    title: t('module.finance'),
    icon: Wallet,
    accent: 'finance',
    to: address,
    footer: (
      <TileAction to="/finanzen?neu=eintrag">
        <Plus aria-hidden className="size-4 text-mod-finance" />
        {t('finance.new')}
      </TileAction>
    ),
  } as const;
  const list = { label: t('finance.next.expense'), items: upcoming(main, today), itemKey: ({ entry }: { entry: FinanceRow }) => entry.id, more: address };
  const debit = ({ entry, day, cents }: (typeof list.items)[number]) => (
    <TileLink to={`/finanzen?eintrag=${entry.id}`}>
      <TileText sub={dayName(day, today)}>{entry.title}</TileText>
      <Money cents={cents} />
    </TileLink>
  );

  if (size === 'small' || !main.length) {
    return (
      <TileFrame {...head} size={size}>
        {main.length ? lead : <TileNote>{t('finance.tile.none')}</TileNote>}
      </TileFrame>
    );
  }

  const notices = soonNotices(main, today);
  const { income, fixed, budgets, once } = summary(main, month, withBudgets);
  const figures = [
    { key: 'income', cents: income },
    { key: 'expense', cents: -fixed },
    ...(withBudgets && main.some((e) => e.kind === 'budget') ? [{ key: 'budget', cents: -budgets } as const] : []),
    ...(once ? [{ key: 'once', cents: once } as const] : []),
  ] as const;
  return (
    <TileFrame {...head} size={size}>
      <div className="grid h-55 grid-cols-2 divide-x divide-border">
        <div className="min-w-0 pr-1">
          {lead}
          {notices.length ? (
            <TileList label={t('finance.tile.notices')} items={notices} max={5 - lead.length} itemKey={({ entry }) => entry.id} more={address}>
              {({ entry, notice }) => (
                <TileLink to={`/finanzen?eintrag=${entry.id}`}>
                  <CalendarClock aria-hidden className="size-5 shrink-0 text-prio-orange" />
                  <TileText sub={noticeText(notice, today)}>{entry.title}</TileText>
                </TileLink>
              )}
            </TileList>
          ) : null}
        </div>
        <div className="min-w-0 pl-1">
          <h3 className="flex h-11 items-center px-3 text-sm font-semibold text-muted-foreground">{list.label}</h3>
          {list.items.length ? (
            <TileList {...list} max={4}>
              {debit}
            </TileList>
          ) : (
            <TileNote>{t('finance.tile.noDebits')}</TileNote>
          )}
        </div>
      </div>
      {size === 'large' ? (
        <div className="mt-1 flex h-[calc(100%-13.75rem-4px)] flex-col border-t border-border px-3 pt-2.5">
          <dl className="flex shrink-0 justify-between gap-4">
            {figures.map(({ key, cents }) => (
              <div key={key} className="min-w-0">
                <dt className="truncate text-sm text-muted-foreground">{t(`finance.${key}`)}</dt>
                <dd className="font-semibold">
                  <Money cents={cents || 0} signed={key === 'once'} />
                </dd>
              </div>
            ))}
          </dl>
          <div className="min-h-0 flex-1 pt-3">
            <h3 className="pb-2 text-sm font-semibold text-muted-foreground">{t('finance.chart.categories')}</h3>
            {amountsHidden ? <p className="text-sm text-muted-foreground">{t('finance.tile.chartHidden')}</p> : <CategoryBars entries={main} month={month} max={4} />}
          </div>
        </div>
      ) : null}
    </TileFrame>
  );
}
