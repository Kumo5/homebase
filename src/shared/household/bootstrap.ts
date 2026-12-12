import type { HomebaseDB } from '@/shared/db/database';
import { putRow } from '@/shared/db/repository';
import { t } from '@/shared/i18n';
import { BOOTSTRAP_UPDATED_AT } from '@/shared/sync/time';
import type { SyncRow } from '@/shared/sync/types';
import { personalHouseholdId, personalMembershipId } from './ids';
import type { HouseholdRole } from './tables';

export type CurrentHousehold = { householdId: string; role: HouseholdRole };

/** Sucht die Mitgliedschaft dieses Nutzers in der lokalen Datenbank (bevorzugt den Standard-Haushalt). */
export async function findCurrentHousehold(db: HomebaseDB, userId: string): Promise<CurrentHousehold | null> {
  const memberships = (await db.rows('household_members').where('user_id').equals(userId).toArray()).filter(
    (m) => !m.deleted_at,
  );
  if (!memberships.length) return null;
  const profile = await db.rows('profiles').get(userId);
  const preferred =
    memberships.find((m) => m.household_id === profile?.default_household_id) ??
    memberships.find((m) => m.household_id === personalHouseholdId(userId)) ??
    memberships[0]!;
  return { householdId: String(preferred.household_id), role: preferred.role as HouseholdRole };
}

/**
 * Erster Login (docs/DATENBANK.md, „Automatischer Haushalt beim ersten Login“):
 * 1. lokal nachsehen, 2. falls online: erst vom Server holen (anderes Gerät war schneller),
 * 3. sonst Profil, Haushalt „Mein Haushalt“ und Eigentümer-Mitgliedschaft mit FESTEN IDs anlegen.
 * Die Startdaten bekommen eine sehr alte Änderungszeit: Echte Änderungen anderer Geräte gewinnen immer,
 * und zwei Geräte, die gleichzeitig starten, erzeugen identische Zeilen statt Doppelten.
 */
export async function ensurePersonalHousehold(options: {
  db: HomebaseDB;
  userId: string;
  email: string | null;
  /** holt den Stand vom Server; darf fehlschlagen (offline) */
  pull: () => Promise<unknown>;
  now?: Date;
}): Promise<CurrentHousehold> {
  const { db, userId, email, pull, now = new Date() } = options;

  const existing = await findCurrentHousehold(db, userId);
  if (existing) return existing;

  try {
    await pull();
  } catch {
    // offline: dann eben lokal anlegen
  }
  const pulled = await findCurrentHousehold(db, userId);
  if (pulled) return pulled;

  const householdId = personalHouseholdId(userId);
  const createdAt = now.toISOString();
  const base = { created_at: createdAt, updated_at: BOOTSTRAP_UPDATED_AT };

  const household: SyncRow = {
    id: householdId,
    name: t('household.defaultName'),
    created_by: userId,
    deleted_at: null,
    ...base,
  };
  const membership: SyncRow = {
    id: personalMembershipId(userId),
    household_id: householdId,
    user_id: userId,
    role: 'owner',
    created_by: userId,
    deleted_at: null,
    ...base,
  };
  const profile: SyncRow = {
    id: userId,
    display_name: email ? email.split('@')[0]!.slice(0, 100) : null,
    default_household_id: householdId,
    settings: {},
    ...base,
  };

  // Lokal vorhandene Fassungen (z. B. Haushalt schon geladen, Mitgliedschaft fehlt) nicht überschreiben
  if (!(await db.rows('households').get(householdId))) await putRow(db, 'households', household);
  if (!(await db.rows('household_members').get(membership.id))) await putRow(db, 'household_members', membership);
  if (!(await db.rows('profiles').get(userId))) await putRow(db, 'profiles', profile);

  return { householdId, role: 'owner' };
}
