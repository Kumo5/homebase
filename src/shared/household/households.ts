import type { HomebaseDB } from '@/shared/db/database';
import { personalHouseholdId } from './ids';
import { isRegion, type Region } from '@/shared/lib/holidays';
import type { HouseholdRole } from './tables';

/** Ein Haushalt, in dem das Konto (noch) Mitglied ist – so, wie die Oberfläche ihn braucht. */
export type MyHousehold = {
  id: string;
  name: string;
  role: HouseholdRole;
  /** der eigene persönliche Haushalt (privat: keine Einladung, kein Austritt, nicht löschbar) */
  personal: boolean;
  /** Bundesland für die Feiertage im Kalender; null = keine anzeigen */
  region: Region | null;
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
      region: isRegion(household.holiday_region) ? household.holiday_region : null,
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

/** Ein Mitglied des aktiven Haushalts, wie die Mitgliederliste es zeigt (Phase 7c) */
export type HouseholdMember = {
  /** ID der Mitgliedschaft (für Rolle ändern / entfernen) */
  id: string;
  role: HouseholdRole;
  /** Konto gelöscht, war bis dahin dabei: Anzeige „Ehemaliges Mitglied“, keine Aktionen (0015) */
  former: boolean;
  /** Anzeigename je Haushalt; null = keiner gesetzt */
  name: string | null;
  isMe: boolean;
  /** nur bei dir: kein Name für diesen Haushalt gesetzt, die anderen sehen „Ohne Namen“ */
  nameMissing: boolean;
};

const ROLE_ORDER: Record<HouseholdRole, number> = { owner: 0, member: 1, guest: 2 };

/**
 * Eigener Anzeigename für die Begrüßung: aus dem aktiven Haushalt, sonst aus einem anderen. Der Name im Profil zählt
 * nicht, er ist nur der vordere Teil der E-Mail-Adresse.
 */
export async function ownDisplayName(db: HomebaseDB, householdId: string, userId: string): Promise<string | null> {
  const mine = (await db.rows('household_members').toArray()).filter((m) => m.user_id === userId && !m.deleted_at);
  mine.sort((a, b) => Number(b.household_id === householdId) - Number(a.household_id === householdId) || a.id.localeCompare(b.id));
  const names = mine.map((m) => (typeof m.display_name === 'string' ? m.display_name.trim() : ''));
  return names.find(Boolean) ?? null;
}

/**
 * Mitglieder eines Haushalts: du zuerst, dann nach Rolle und Namen, zuletzt Ehemalige (Konto gelöscht).
 * Ausgetretene und Entfernte erscheinen nicht. Für dich gilt ohne eigenen
 * Anzeigenamen der Name aus deinem Profil (sieht nur du; die anderen sehen „Ohne Namen“).
 */
export async function householdMembers(db: HomebaseDB, householdId: string, userId: string): Promise<HouseholdMember[]> {
  const rows = (await db.rows('household_members').where('household_id').equals(householdId).toArray()).filter(
    (m) => !m.deleted_at || Boolean(m.account_deleted_at),
  );
  const profile = await db.rows('profiles').get(userId);
  const ownName = typeof profile?.display_name === 'string' && profile.display_name.trim() ? profile.display_name : null;
  const members = rows.map((m): HouseholdMember => {
    const isMe = m.user_id === userId;
    const display = typeof m.display_name === 'string' && m.display_name.trim() ? m.display_name : null;
    return {
      id: m.id,
      role: m.role as HouseholdRole,
      former: Boolean(m.deleted_at),
      name: display ?? (isMe ? ownName : null),
      isMe,
      nameMissing: isMe && !display,
    };
  });
  return members.sort(
    (a, b) =>
      Number(b.isMe) - Number(a.isMe) ||
      Number(a.former) - Number(b.former) ||
      ROLE_ORDER[a.role] - ROLE_ORDER[b.role] ||
      (a.name ?? '\uffff').localeCompare(b.name ?? '\uffff', 'de', { sensitivity: 'base' }),
  );
}
