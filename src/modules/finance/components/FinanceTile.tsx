import { useId } from 'react';
import { Link } from 'react-router';
import { ChevronRight, Lock, Plus, Wallet } from 'lucide-react';
import { t } from '@/shared/i18n';
import { useToday } from '@/shared/lib/useToday';
import { cn } from '@/shared/lib/utils';
import { ModuleIcon } from '@/shared/ui/module-icon';
import { monthOf, summary } from '../data/finance';
import { useFinance } from '../data/hooks';
import { dayName, monthName } from './describe';
import { Money } from './Money';
import { upcoming } from './Overview';

const rowLink =
  'flex min-h-11 items-center gap-3 rounded-lg px-3 transition-colors hover:bg-muted/60 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none';

/** Kachel „Finanzen“: der eigene Topf mit den nächsten drei Abbuchungen; der gemeinsame nur als eine Zeile, nie vermischt */
export default function FinanceTile() {
  const data = useFinance();
  const today = useToday();
  const titleId = useId();
  if (!data) return <div className="h-32 rounded-2xl border border-border bg-card" aria-hidden />;
  const month = monthOf(today);
  const own = data.personal ? data.entries : data.entries.filter((e) => e.visibility === 'private');
  const shared = data.personal ? [] : data.entries.filter((e) => e.visibility === 'household');
  // Ohne eigene Einträge steht der gemeinsame Topf vorn
  const main = own.length ? own : shared;
  const isPrivate = main === own && !data.personal;
  const query = main === shared && main.length ? '?topf=alle' : '';
  const next = upcoming(main, today).slice(0, 3);

  return (
    <section aria-labelledby={titleId} className="flex flex-col gap-1 rounded-2xl border border-border bg-card p-2">
      <Link to={`/finanzen${query}`} className={cn(rowLink, 'group min-h-12 py-1')}>
        <ModuleIcon icon={Wallet} accent="finance" size="sm" />
        <span id={titleId} className="flex-1 font-semibold">
          {t('module.finance')}
        </span>
        <ChevronRight aria-hidden className="size-5 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
      </Link>

      {main.length ? (
        <>
          <div className="border-t border-border px-3 pt-2 pb-1">
            <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
              {t(main === shared ? 'finance.tile.household' : 'finance.free', { month: monthName(month, today) })}
              {isPrivate ? (
                <>
                  <Lock aria-hidden className="size-4 shrink-0" />
                  <span className="sr-only">, {t('finance.pot.private')}</span>
                </>
              ) : null}
            </p>
            <p className="text-[28px] leading-tight font-bold tracking-[-0.02em]">
              <Money cents={summary(main, month).free} />
            </p>
          </div>
          {next.length ? (
            <ul className="flex flex-col border-t border-border pt-1">
              {next.map(({ entry, day, cents }) => (
                <li key={entry.id}>
                  <Link to={`/finanzen?eintrag=${entry.id}`} className={rowLink}>
                    <span className="min-w-0 flex-1 py-1.5">
                      <span className="block [overflow-wrap:anywhere]">{entry.title}</span>
                      <span className="block text-sm text-muted-foreground">{dayName(day, today)}</span>
                    </span>
                    <Money cents={cents} />
                  </Link>
                </li>
              ))}
            </ul>
          ) : null}
          {own.length && shared.length ? (
            <Link to="/finanzen?topf=alle" className={cn(rowLink, 'border-t border-border')}>
              <span className="flex-1 text-[15px]">{t('finance.tile.household', { month: monthName(month, today) })}</span>
              <Money cents={summary(shared, month).free} />
            </Link>
          ) : null}
        </>
      ) : (
        <p className="border-t border-border px-3 pt-3 pb-2 text-sm text-muted-foreground">{t('finance.tile.none')}</p>
      )}

      <div className="flex border-t border-border pt-1">
        <Link to="/finanzen?neu=eintrag" className={cn(rowLink, 'gap-2 text-sm font-semibold')}>
          <Plus aria-hidden className="size-4 text-mod-finance" />
          {t('finance.new')}
        </Link>
      </div>
    </section>
  );
}
