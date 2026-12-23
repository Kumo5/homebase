import { z } from 'zod';
import { onProfileCollision } from '@/shared/modules/layout';
import type { SyncRow, SyncTableConfig } from '@/shared/sync/types';
import { personalHouseholdId, personalMembershipId } from './ids';

/**
 * Fundament-Tabellen (docs/DATENBANK.md, Abschnitt 3). Die Reihenfolge ist die Upload-Reihenfolge:
 * erst der Haushalt, dann die Mitgliedschaft (prüft den Haushalt), dann das Profil (verweist auf ihn).
 * Unbekannte Spalten vom Server bleiben erhalten (looseObject), damit spätere Erweiterungen nicht verloren gehen.
 */

const timestamp = z.string().min(1);
const nullableTimestamp = timestamp.nullable();

export const householdSchema = z.looseObject({
  id: z.uuid(),
  name: z.string().min(1).max(100),
  created_by: z.uuid(),
  created_at: timestamp,
  updated_at: timestamp,
  deleted_at: nullableTimestamp,
  server_updated_at: timestamp,
});

export const householdRoleSchema = z.enum(['owner', 'member', 'guest']);
export type HouseholdRole = z.infer<typeof householdRoleSchema>;

export const householdMemberSchema = z.looseObject({
  id: z.uuid(),
  household_id: z.uuid(),
  /** leer, wenn das Konto gelöscht ist (0015) */
  user_id: z.uuid().nullable(),
  role: householdRoleSchema,
  created_by: z.uuid(),
  created_at: timestamp,
  updated_at: timestamp,
  deleted_at: nullableTimestamp,
  server_updated_at: timestamp,
});

export const profileSchema = z.looseObject({
  id: z.uuid(),
  display_name: z.string().max(100).nullable(),
  default_household_id: z.uuid().nullable(),
  settings: z.record(z.string(), z.unknown()),
  created_at: timestamp,
  updated_at: timestamp,
  server_updated_at: timestamp,
});

export type HouseholdRow = z.infer<typeof householdSchema>;
export type HouseholdMemberRow = z.infer<typeof householdMemberSchema>;
export type ProfileRow = z.infer<typeof profileSchema>;

/**
 * Nur der persönliche Haushalt und die eigene Eigentümer-Mitgliedschaft darin gehen über den normalen
 * Upload (Erststart, auch offline). Alles andere an Haushalten und Mitgliedschaften ändert die App nur über
 * die geprüften Datenbank-Funktionen (0011, z. B. homebase.create_household); die Sync-Engine lädt es nur herunter.
 */
export function isUploadableHousehold(row: SyncRow): boolean {
  return typeof row.created_by === 'string' && row.id === personalHouseholdId(row.created_by) && !row.deleted_at;
}

export function isUploadableMembership(row: SyncRow): boolean {
  return (
    typeof row.user_id === 'string' &&
    row.id === personalMembershipId(row.user_id) &&
    row.household_id === personalHouseholdId(row.user_id) &&
    row.role === 'owner' &&
    !row.deleted_at
  );
}

export const foundationTables: SyncTableConfig[] = [
  {
    name: 'households',
    schema: householdSchema as z.ZodType<SyncRow>,
    scope: 'user',
    uploadable: isUploadableHousehold,
  },
  {
    name: 'household_members',
    schema: householdMemberSchema as z.ZodType<SyncRow>,
    scope: 'user',
    indexes: ['household_id', 'user_id'],
    uploadable: isUploadableMembership,
  },
  {
    name: 'profiles',
    schema: profileSchema as z.ZodType<SyncRow>,
    scope: 'user',
    // Wartet hier eine Änderung, führt erst der nächste Upload beide Fassungen zusammen (Anordnung, je Feld)
    keepPending: () => true,
    onCollision: onProfileCollision,
  },
];
