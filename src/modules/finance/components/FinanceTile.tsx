import { CalendarClock, Plus, Wallet } from 'lucide-react';
import { t } from '@/shared/i18n';
import { useToday } from '@/shared/lib/useToday';
import type { TileProps } from '@/shared/modules/types';
import { HomeTile, HomeTileSkeleton, TileAction, TileFrame, TileLink, TileList, TileLock, TileNote, TileText } from '@/shared/ui/home-tile';
import { monthOf, summary } from '../data/finance';
import { useFinance, useHiddenAmounts } from '../data/hooks';
import type { FinanceRow } from '../data/tables';
import { TileChart } from './Charts';
import { dayName, monthName, noticeText } from './describe';
import { Money } from './Money';
import { soonNotices, upcoming } from './Overview';

/**
 * Kachel „Finanzen“: der eigene Topf mit den nächsten Abbuchungen; der gemeinsame nur als eine Zeile, nie vermischt. Breit: dazu bald ablaufende
 * Fristen. Groß: dazu Einnahmen, Ausgaben und ein Diagramm, alles aus demselben Topf wie oben.
 */
export default function FinanceTile({ size }: TileProps) {
  const data = useFinance();
  const today = useToday();
  const [amountsHidden] = useHiddenAmounts();
  if (!data) return <HomeTileSkeleton size={size} />;
  const month = monthOf(today);
  const own = data.personal ? data.entries : data.entries.filter((e) => e.visibility === 'private');
  const shared = data.personal ? [] : data.entries.filter((e) => e.visibility === 'household');
  // Ohne eigene Einträge steht der gemeinsame Topf vorn
  const main = own.length ? own : shared;
  const isPrivate = main === own && !data.personal;
  const address = `/finanzen${main === shared && main.length ? '?topf=alle' : ''}`;
  const names = { month: monthName(month, today) };

  const lead = main.length
    ? [
        <TileLink key="free" to={address}>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm leading-[18px] text-muted-foreground">{t(main === shared ? 'finance.tile.household' : 'finance.free', names)}</span>
            <span className="block text-[21px] leading-[25px] font-bold tracking-[-0.02em]">
              <Money cents={summary(main, month).free} />
            </span>
          </span>
          {isPrivate ? <TileLock label={t('finance.pot.private')} /> : null}
        </TileLink>,
        ...(own.length && shared.length
          ? [
              <TileLink key="shared" to="/finanzen?topf=alle">
                <TileText>{t('finance.tile.household', names)}</TileText>
                <Money cents={summary(shared, month).free} />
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
    return size === 'small' ? (
      <HomeTile {...head} {...list} lead={lead} empty={t('finance.tile.none')}>
        {debit}
      </HomeTile>
    ) : (
      <TileFrame {...head} size={size}>
        <TileNote>{t('finance.tile.none')}</TileNote>
      </TileFrame>
    );
  }

  const notices = soonNotices(main, today);
  const { income, fixed, budgets, once } = summary(main, month);
  const figures = [
    { key: 'income', cents: income },
    { key: 'expense', cents: -fixed },
    ...(main.some((e) => e.kind === 'budget') ? [{ key: 'budget', cents: -budgets } as const] : []),
    ...(main.some((e) => e.once_on) ? [{ key: 'once', cents: once } as const] : []),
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
          {amountsHidden || !main.some((e) => e.kind === 'expense') ? (
            <p className="pt-3 text-sm text-muted-foreground">{t(amountsHidden ? 'finance.tile.chartHidden' : 'finance.chart.nothing')}</p>
          ) : (
            <TileChart entries={main} today={today} className="min-h-0 flex-1 pb-1" />
          )}
        </div>
      ) : null}
    </TileFrame>
  );
}
