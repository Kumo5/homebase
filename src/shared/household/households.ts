import type { HomebaseDB } from '@/shared/db/database';
import { personalHouseholdId } from './ids';
import type { HouseholdRole } from './tables';

/** Ein Haushalt, in dem das Konto (noch) Mitglied ist – so, wie die Oberfläche ihn braucht. */
export type MyHousehold = {
  id: string;
  name: string;
  role: HouseholdRole;
  /** der eigene persönliche Haushalt (privat: keine Einladung, kein Austritt, nicht löschbar) */
  personal: boolean;
};

/**
 * Alle Haushalte mit aktiver eigener Mitgliedschaft, persönlicher Haushalt zuerst, dann nach Namen.
 * Ein Haushalt, dessen Zeile (noch) fehlt, erscheint nicht.
 */
export async function myHouseholds(db: HomebaseDB, userId: string): Promise<MyHousehold[]> {
  const memberships = (await db.rows('household_members').where('user_id').equals(userId).toArray()).filter(
    (m) => !m.deleted_at,
  );
  const personalId = personalHouseholdId(userId);
  const result: MyHousehold[] = [];
  for (const m of memberships) {
    const household = await db.rows('households').get(String(m.household_id));
    if (!household || household.deleted_at) continue;
    result.push({
      id: household.id,
      name: String(household.name),
      role: m.role as HouseholdRole,
      personal: household.id === personalId,
    });
  }
  return result.sort(
    (a, b) => Number(b.personal) - Number(a.personal) || a.name.localeCompare(b.name, 'de', { sensitivity: 'base' }),
  );
}

/** IDs aller Haushalte mit aktiver eigener Mitgliedschaft (für den Download der Sync-Engine). */
export async function activeHouseholdIds(db: HomebaseDB, userId: string): Promise<string[]> {
  const memberships = await db.rows('household_members').where('user_id').equals(userId).toArray();
  return [...new Set(memberships.filter((m) => !m.deleted_at).map((m) => String(m.household_id)))];
}

/**
 * Welcher Haushalt ist aktiv? Der zuletzt auf diesem Gerät gewählte, sonst der persönliche, sonst der erste.
 * Ist der gewählte nicht mehr da (entfernt, gelöscht), fällt die App in den persönlichen zurück.
 */
export function pickActive(list: MyHousehold[], preferred: string | null): MyHousehold | null {
  return list.find((h) => h.id === preferred) ?? list.find((h) => h.personal) ?? list[0] ?? null;
}

const PREF_PREFIX = 'homebase:active-household:';

/** Gewählter Haushalt je Gerät und Konto (localStorage, nicht synchronisiert). */
export function readActivePreference(userId: string, storage: Pick<Storage, 'getItem'> = localStorage): string | null {
  try {
    return storage.getItem(PREF_PREFIX + userId);
  } catch {
    return null;
  }
}

export function writeActivePreference(
  userId: string,
  householdId: string,
  storage: Pick<Storage, 'setItem'> = localStorage,
): void {
  try {
    storage.setItem(PREF_PREFIX + userId, householdId);
  } catch {
    // privater Modus o. Ä.: dann gilt die Wahl nur bis zum Neuladen
  }
}
