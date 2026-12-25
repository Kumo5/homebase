import { nameKey } from '@/shared/catalog/names';
import { t } from '@/shared/i18n';
import type { SearchProvider } from '@/shared/search/types';
import { financeAddress } from './api';
import { dayName } from './components/describe';
import { Money } from './components/Money';
import { currentStep, isOver, monthOf, nextDue, onceCents } from './data/finance';
import { amountsHidden, visibleEntries } from './data/hooks';
import type { FinanceRow } from './data/tables';

/**
 * Finanzen, nur für Mitglieder (Manifest `membersOnly`). Beträge zeigt `Money`: Sind sie über das Auge verborgen, stehen sie
 * auch hier nicht. Dann bleibt auch der Text einer Notiz verdeckt, denn darin kann ein Betrag stehen (Wunsch 2026-12-25).
 */
export const search: SearchProvider = async ({ db, userId, householdId, personal, today }) => {
  const rows = (await db.rows('finance_entries').where('household_id').equals(householdId).toArray()) as FinanceRow[];
  const over = (row: FinanceRow) => isOver(row, today) || Boolean(row.once_on && row.once_on < today);
  return visibleEntries(rows, userId)
    .sort((a, b) => a.title.localeCompare(b.title, 'de') || a.id.localeCompare(b.id))
    .map((row) => {
      const step = currentStep(row.steps, monthOf(today));
      const due = row.once_on || row.kind === 'budget' ? null : nextDue(row, today);
      const cents = row.once_on ? onceCents(row) : row.kind === 'income' ? step.cents : -step.cents || 0;
      const detail = row.once_on
        ? [t('finance.rhythm.once'), dayName(row.once_on, today)]
        : [
            row.kind === 'budget' ? t('search.finance.budget') : null,
            row.kind === 'budget' && step.every === 1 ? null : t(`finance.rhythm.${step.every}`),
            isOver(row, today)
              ? t('finance.row.ended', { day: dayName(row.ends_on!, today) })
              : due
                ? t(`finance.row.next.${row.kind === 'income' ? 'income' : 'expense'}`, { day: dayName(due.day, today) })
                : null,
          ];
      return {
        id: row.id,
        title: row.title,
        detail: detail.filter(Boolean).join(', '),
        fields: [
          ...(row.category && nameKey(row.category) !== nameKey(row.title) ? [{ label: t('search.category'), text: row.category }] : []),
          ...(row.notes ? [{ label: t('search.note'), text: row.notes, secret: amountsHidden }] : []),
        ],
        trailing: <Money cents={cents} signed />,
        isPrivate: !personal && row.visibility === 'private',
        late: over(row),
        to: financeAddress(row.id),
      };
    });
};
