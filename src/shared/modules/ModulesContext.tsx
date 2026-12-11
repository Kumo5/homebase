import { createContext, useContext, type ReactNode } from 'react';
import type { ModuleManifest } from './types';

/**
 * Stellt die Liste aller Module bereit. So können z. B. die Einstellungen alle Module zum Ausblenden
 * anzeigen, ohne selbst die App-Registry (src/app/modules.ts) zu importieren.
 */
const ModulesContext = createContext<readonly ModuleManifest[] | null>(null);

export function ModulesProvider({ modules, children }: { modules: readonly ModuleManifest[]; children: ReactNode }) {
  return <ModulesContext.Provider value={modules}>{children}</ModulesContext.Provider>;
}

export function useModules(): readonly ModuleManifest[] {
  const modules = useContext(ModulesContext);
  if (!modules) throw new Error('useModules muss innerhalb von ModulesProvider verwendet werden.');
  return modules;
}
