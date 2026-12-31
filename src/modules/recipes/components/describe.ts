import { LOCALE, t } from '@/shared/i18n';
import { addDays, toDate } from '@/shared/lib/days';
import { amountText, type Amount } from '../data/amounts';
import type { ItemCheck } from '../data/kitchen';

export const servingsText = (count: number) => t(count === 1 ? 'recipes.servings.one' : 'recipes.servings.many', { count });
export const ingredientCount = (count: number) => t(count === 1 ? 'recipes.count.one' : 'recipes.count.many', { count });
export const amountsText = (amounts: readonly Amount[]) => amounts.map(amountText).filter(Boolean).join(' + ');

const stockText = (check: ItemCheck) => {
  const amount = amountsText(check.stock);
  return amount ? t('recipes.check.stock', { amount }) : t('recipes.check.stockNoAmount');
};
const listText = (check: ItemCheck) => {
  const amount = amountsText(check.listed);
  return amount ? t('recipes.check.list', { amount }) : t('recipes.check.listNoAmount');
};

/** Ein Satz unter der Zutat: warum sie auf die Liste kommt, nicht kommt oder zu prüfen ist */
export function reason(check: ItemCheck, chosen: { extra: boolean; skipped: boolean }): string {
  const { result } = check;
  const missing = result.missing ? amountText(result.missing) : '';
  if (result.state === 'staple') return t('recipes.check.staple');
  if (result.state === 'ask') {
    if (chosen.extra) return missing ? t('recipes.check.pickedAmount', { amount: missing }) : t('recipes.check.picked');
    if (result.because === 'mixed') return t('recipes.check.mixed', { amount: amountsText(check.measured) });
    if (result.because === 'others') return t('recipes.check.others');
    const known = [result.because !== 'list' && stockText(check), result.because !== 'stock' && listText(check)].filter(Boolean).join('. ');
    return t('recipes.check.enough', { text: known });
  }
  if (result.state === 'have') {
    return result.because === 'list' ? listText(check) : result.because === 'both' ? t('recipes.check.both') : stockText(check);
  }
  if (chosen.skipped) return t('recipes.check.skipped');
  const there = (result.inStock?.quantity ?? 0) + (result.onList?.quantity ?? 0);
  if (there && missing) {
    const amount = amountText({ quantity: there, unit: (result.inStock ?? result.onList)!.unit });
    const where = result.inStock && result.onList ? 'recipes.check.partBoth' : result.inStock ? 'recipes.check.partStock' : 'recipes.check.partList';
    const have = [t(where, { amount }), result.forOthers && t('recipes.check.partOthers', { amount: amountText(result.forOthers) })].filter(Boolean).join(', ');
    return t('recipes.check.part', { have, amount: missing });
  }
  if (check.expired.length) return t('recipes.check.expired', { amount: amountsText(check.expired) || t('recipes.info.noAmount') });
  return t('recipes.check.missing');
}

const long = new Intl.DateTimeFormat(LOCALE, { weekday: 'long', day: 'numeric', month: 'long' });
const short = new Intl.DateTimeFormat(LOCALE, { day: 'numeric', month: 'short' });
const weekday = new Intl.DateTimeFormat(LOCALE, { weekday: 'short' });

/** „Dienstag, 29. Dezember“ */
export const fullDay = (day: string) => long.format(toDate(day));
/** „Di“ und „29.“ */
export const dayParts = (day: string) => ({ weekday: weekday.format(toDate(day)).replace('.', ''), date: `${Number(day.slice(8))}.` });
/** „28. Dez. bis 3. Jan.“ */
export const weekRange = (monday: string) => t('recipes.week.range', { from: short.format(toDate(monday)), to: short.format(toDate(addDays(monday, 6))) });
