/**
 * Öffentliche Schnittstelle des Vorrats für andere Module (Regel: Module importieren voneinander nur api.ts).
 * Erster Nutzer: Einkauf (Phase 4b) – nach „Einkauf abschließen“ das Einbuchen anbieten.
 */

export { RestockSheet, type BoughtEntry } from './components/RestockSheet';

/** Modul-ID (zum Prüfen, ob der Vorrat auf diesem Gerät ausgeblendet ist) */
export const PANTRY_MODULE_ID = 'pantry';
