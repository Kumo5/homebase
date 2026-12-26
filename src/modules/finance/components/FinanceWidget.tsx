import { t } from '@/shared/i18n';
import { useToday } from '@/shared/lib/useToday';
import { TileLock } from '@/shared/ui/home-tile';
import { WidgetNote } from '@/shared/ui/home-widget';
import { frontPot, monthOf } from '../data/finance';
import { useFinance } from '../data/hooks';
import { monthName } from './describe';
import { Money } from './Money';

/** Widget „Finanzen“: nur, was frei verfügbar ist; bewusst keine Abbuchungen. „Beträge verbergen“ gilt auch hier. */
export default function FinanceWidget() {
  const data = useFinance();
  const today = useToday();
  if (!data) return null;
  const month = monthOf(today);
  const { main, isPrivate, isShared, free } = frontPot(data, month);
  if (!main.length) return <WidgetNote>{t('finance.tile.none')}</WidgetNote>;
  return (
    <div className="flex min-h-0 flex-1 flex-col justify-center gap-1">
      <p className="text-sm text-muted-foreground">
        {t(isShared ? 'finance.tile.household' : 'finance.free', { month: monthName(month, today) })}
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
}
