import type { HomebaseDB } from '@/shared/db/database';
import { updateRow } from '@/shared/db/repository';
import { t } from '@/shared/i18n';
import type { Region } from '@/shared/lib/holidays';
import { callRpc } from '@/shared/sync/rpc';
import { TransportError } from '@/shared/sync/types';
import type { MyHousehold } from './households';

/**
 * Haushalte anlegen, umbenennen, löschen (Phase 7a). Weitere Haushalte ändern sich nur über die geprüften
 * Datenbank-Funktionen (Migration 0011) und damit nur online. Der persönliche Haushalt wird wie bisher
 * lokal umbenannt und über die Sync-Engine übertragen (auch offline).
 */

export const HOUSEHOLD_NAME_MAX = 100;

/**
 * Legt einen weiteren Haushalt an (du bist Eigentümer). Die ID entsteht einmal je Dialog (`crypto.randomUUID()`),
 * damit ein Wiederholen nach verlorener Antwort keinen zweiten Haushalt anlegt (die Funktion ist dafür wiederholbar).
 */
export async function createHousehold(id: string, name: string): Promise<void> {
  await callRpc('create_household', { p_id: id, p_name: name.trim() });
}

export async function renameHousehold(db: HomebaseDB, household: MyHousehold, name: string): Promise<void> {
  const clean = name.trim();
  if (household.personal) {
    await updateRow(db, 'households', household.id, { name: clean });
    return;
  }
  await callRpc('rename_household', { p_id: household.id, p_name: clean });
}

/** Bundesland für die Feiertage (0020); null = keine anzeigen. Wie der Name nur durch Eigentümer. */
export async function setHolidayRegion(db: HomebaseDB, household: MyHousehold, region: Region | null): Promise<void> {
  if (household.personal) {
    await updateRow(db, 'households', household.id, { holiday_region: region });
    return;
  }
  await callRpc('set_holiday_region', { p_id: household.id, p_region: region });
}

export async function deleteHousehold(household: MyHousehold): Promise<void> {
  await callRpc('delete_household', { p_id: household.id });
}

/** Verständliche Meldung zu einem Fehler aus den Haushalts-Funktionen */
export function householdErrorMessage(error: unknown): string {
  if (error instanceof TransportError) {
    if (error.kind === 'offline') return t('households.error.offline');
    switch (error.code) {
      case 'not_owner':
        return t('households.error.notOwner');
      case 'personal_household':
        return t('households.error.personal');
      case 'invalid_name':
        return t('validation.required');
      case 'too_many_households':
        return t('households.error.tooMany');
    }
  }
  return t('households.error.generic');
}
