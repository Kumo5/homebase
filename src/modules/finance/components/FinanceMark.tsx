import { t } from '@/shared/i18n';
import { useToday } from '@/shared/lib/useToday';
import type { HomeMarkProps } from '@/shared/modules/types';
import { HomeMark } from '@/shared/ui/home-mark';
import { noticeOf } from '../data/finance';
import { useFinance } from '../data/hooks';

/** Punkt am Symbol „Finanzen“: Eine Kündigungsfrist oder ein Ende naht (wie der Hinweis im Bereich). Nie Beträge. */
export default function FinanceMark({ show }: HomeMarkProps) {
  const data = useFinance();
  const today = useToday();
  if (!show || !data) return null;
  return <HomeMark label={data.entries.some((e) => noticeOf(e, today)?.soon) ? t('finance.mark') : null} />;
}
