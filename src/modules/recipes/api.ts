/**
 * Öffentliche Schnittstelle der Rezepte für andere Module (Regel: Module importieren voneinander nur api.ts).
 * Nutzer: Kalender, der geplante Gerichte an ihrem Tag zeigt.
 */
export { DishRow } from './components/DishRow';
export { dishAddress, useDishLines, type DishLine } from './data/dishLines';

/** Modul-ID (zum Prüfen, ob die Rezepte auf diesem Gerät ausgeblendet sind) */
export const RECIPES_MODULE_ID = 'recipes';
