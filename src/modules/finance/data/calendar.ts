import { addDays } from '@/shared/lib/days';
import { debitsIn, isOver, type Pot } from './finance';
import type { FinanceRow } from './tables';

/** Etwas aus den Finanzen an einem Tag des Kalenders. Nie eine Kopie in der Datenbank, nur gerechnet. */
export type MoneyEntry = {
  key: string;
  day: string;
  row: FinanceRow;
  /** Abbuchung oder letzter Tag zum Kündigen */
  type: 'debit' | 'cancel';
  cents: number;
};

/** So weit im Voraus zeigt der Kalender regelmäßige Abbuchungen (wie bei den Aufgaben) */
export const PREVIEW_DAYS = 366;
/** Ab so vielen Abbuchungen an einem Tag und Topf wird eine Zeile daraus */
const GROUP_FROM = 3;

/** Kann der Eintrag im Kalender überhaupt erscheinen? */
export const hasCalendarDay = (row: FinanceRow): boolean =>
  row.kind === 'expense' && Boolean(row.once_on || row.cancel_by || row.steps.some((s) => s.due));

/** Abbuchungen, einmalige Ausgaben und Kündigungsfristen in [from, to]. Einnahmen und Budgets stehen nicht im Kalender. */
export function calendarMoney(entries: readonly FinanceRow[], from: string, to: string, today: string): MoneyEntry[] {
  const horizon = addDays(today, PREVIEW_DAYS);
  const found: MoneyEntry[] = [];
  for (const row of entries) {
    if (row.kind !== 'expense') continue;
    for (const { day, cents } of debitsIn(row, from, row.once_on || to < horizon ? to : horizon)) {
      found.push({ key: `${row.id}:${day}`, day, row, type: 'debit', cents });
    }
    if (row.cancel_by && row.cancel_by >= from && row.cancel_by <= to && !isOver(row, row.cancel_by)) {
      found.push({ key: `${row.id}:cancel`, day: row.cancel_by, row, type: 'cancel', cents: 0 });
    }
  }
  return found.sort(
    (a, b) =>
      a.day.localeCompare(b.day) ||
      Number(a.type === 'debit') - Number(b.type === 'debit') ||
      b.cents - a.cents ||
      a.row.title.localeCompare(b.row.title, 'de'),
  );
}

export type MoneyLine = { key: string; pot: Pot } & ({ entry: MoneyEntry; group: null } | { entry: null; group: MoneyEntry[] });

/** Zeilen eines Tages: Fristen immer einzeln, viele Abbuchungen zusammengefasst, je Topf für sich (nie vermischt) */
export function moneyLines(entries: readonly MoneyEntry[]): MoneyLine[] {
  const single = (entry: MoneyEntry): MoneyLine => ({ key: entry.key, pot: entry.row.visibility, entry, group: null });
  const debits = (pot: Pot): MoneyLine[] => {
    const own = entries.filter((e) => e.type === 'debit' && e.row.visibility === pot);
    return own.length < GROUP_FROM ? own.map(single) : [{ key: `${pot}:${own[0]!.day}`, pot, entry: null, group: own }];
  };
  return [...entries.filter((e) => e.type === 'cancel').map(single), ...debits('private'), ...debits('household')];
}
