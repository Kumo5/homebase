import { useCallback } from 'react';
import { catalogImportRules } from '@/shared/catalog/importRules';
import { useAllModules } from '@/shared/modules/ModulesContext';
import type { ImportRules } from './types';

/** Lädt die Regeln aller Bereiche; sie werden erst beim Sichern und Einlesen gebraucht */
export function useImportRules(): () => Promise<ImportRules> {
  const modules = useAllModules();
  return useCallback(async () => Object.assign({}, catalogImportRules, ...(await Promise.all(modules.map((m) => m.importRules?.())))) as ImportRules, [modules]);
}
