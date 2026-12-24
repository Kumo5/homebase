import { createContext, useContext, useMemo, type ReactNode } from 'react';
import type { ModuleManifest } from './types';

/**
 * Stellt die Liste aller Module bereit. So können z. B. die Einstellungen alle Module zum Ausblenden
 * anzeigen, ohne selbst die App-Registry (src/app/modules.ts) zu importieren.
 */
type Value = { all: readonly ModuleManifest[]; shown: readonly ModuleManifest[] };
const ModulesContext = createContext<Value | null>(null);

export function ModulesProvider({ modules, children }: { modules: readonly ModuleManifest[]; children: ReactNode }) {
  const value = useMemo(() => ({ all: modules, shown: modules }), [modules]);
  return <ModulesContext.Provider value={value}>{children}</ModulesContext.Provider>;
}

/** Im Haushalt, in dem man Gast ist, gibt es Bereiche mit `membersOnly` nicht: weder in Leisten noch als Kachel oder Seite */
export function RoleModules({ guest, children }: { guest: boolean; children: ReactNode }) {
  const all = useAllModules();
  const value = useMemo(() => ({ all, shown: guest ? all.filter((m) => !m.membersOnly) : all }), [all, guest]);
  return <ModulesContext.Provider value={value}>{children}</ModulesContext.Provider>;
}

function useValue(): Value {
  const value = useContext(ModulesContext);
  if (!value) throw new Error('useModules muss innerhalb von ModulesProvider verwendet werden.');
  return value;
}

/** Bereiche, die es im aktiven Haushalt gibt */
export const useModules = (): readonly ModuleManifest[] => useValue().shown;

/** Wirklich alle, unabhängig vom aktiven Haushalt (der Import kann in einen anderen gehen) */
export const useAllModules = (): readonly ModuleManifest[] => useValue().all;
