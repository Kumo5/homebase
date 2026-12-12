import { z } from 'zod';
import type { SyncRow, SyncTableConfig } from '@/shared/sync/types';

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
  user_id: z.uuid(),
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

export const foundationTables: SyncTableConfig[] = [
  { name: 'households', schema: householdSchema as z.ZodType<SyncRow>, scope: 'user' },
  {
    name: 'household_members',
    schema: householdMemberSchema as z.ZodType<SyncRow>,
    scope: 'user',
    indexes: ['household_id', 'user_id'],
  },
  { name: 'profiles', schema: profileSchema as z.ZodType<SyncRow>, scope: 'user' },
];
