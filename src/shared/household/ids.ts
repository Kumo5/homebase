import { v5 } from 'uuid';

/**
 * Namensraum für die festen IDs (UUID v5). Steht genauso in
 * supabase/migrations/0002_fundament.sql (homebase_private.personal_household_id) und
 * darf NIE geändert werden – sonst passen die IDs nicht mehr zu den Server-Regeln.
 */
export const HOMEBASE_ID_NAMESPACE = 'ecd33c1c-5ade-4ca4-a89b-fcc43ad3a989';

/** Feste ID des persönlichen Haushalts: gleiche Nutzer-ID → immer gleiche Haushalts-ID (auf jedem Gerät). */
export function personalHouseholdId(userId: string): string {
  return v5(`${userId.toLowerCase()}:personal`, HOMEBASE_ID_NAMESPACE);
}

/** Feste ID der eigenen Eigentümer-Mitgliedschaft im persönlichen Haushalt. */
export function personalMembershipId(userId: string): string {
  return v5(`${userId.toLowerCase()}:personal:owner`, HOMEBASE_ID_NAMESPACE);
}
