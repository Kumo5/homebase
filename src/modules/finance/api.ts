/**
 * Öffentliche Schnittstelle der Finanzen für andere Module (Regel: Module importieren voneinander nur api.ts).
 * Nutzer: Kalender, der Abbuchungen und Kündigungsfristen an ihren Tagen zeigt. Gäste bekommen aus useFinance nichts.
 */
export { MoneyIcon, moneyName, MoneyRow } from './components/CalendarMoney';
export { calendarMoney, hasCalendarDay, moneyLines, type MoneyEntry, type MoneyLine } from './data/calendar';
export { useFinance } from './data/hooks';

/** Modul-ID (zum Prüfen, ob die Finanzen auf diesem Gerät ausgeblendet sind) */
export const FINANCE_MODULE_ID = 'finance';

/** Adresse, die den Eintrag in seinem Topf öffnet */
export const financeAddress = (id: string) => `/finanzen?eintrag=${id}`;
