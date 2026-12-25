import { Plus, Wallet } from 'lucide-react';
import { t } from '@/shared/i18n';
import { useToday } from '@/shared/lib/useToday';
import { HomeTile, HomeTileSkeleton, TileAction, TileLink, TileLock, TileText } from '@/shared/ui/home-tile';
import { monthOf, summary } from '../data/finance';
import { useFinance } from '../data/hooks';
import { dayName, monthName } from './describe';
import { Money } from './Money';
import { upcoming } from './Overview';

/** Kachel „Finanzen“: der eigene Topf mit den nächsten Abbuchungen; der gemeinsame nur als eine Zeile, nie vermischt */
export default function FinanceTile() {
  const data = useFinance();
  const today = useToday();
  if (!data) return <HomeTileSkeleton />;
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

  return (
    <HomeTile
      title={t('module.finance')}
      icon={Wallet}
      accent="finance"
      to={address}
      label={t('finance.next.expense')}
      lead={lead}
      items={upcoming(main, today)}
      itemKey={({ entry }) => entry.id}
      empty={t('finance.tile.none')}
      more={address}
      footer={
        <TileAction to="/finanzen?neu=eintrag">
          <Plus aria-hidden className="size-4 text-mod-finance" />
          {t('finance.new')}
        </TileAction>
      }
    >
      {({ entry, day, cents }) => (
        <TileLink to={`/finanzen?eintrag=${entry.id}`}>
          <TileText sub={dayName(day, today)}>{entry.title}</TileText>
          <Money cents={cents} />
        </TileLink>
      )}
    </HomeTile>
  );
}
