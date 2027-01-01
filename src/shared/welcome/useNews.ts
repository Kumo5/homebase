import { useMemo } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useHiddenModules } from '@/shared/modules/hiddenModules';
import { useModules } from '@/shared/modules/ModulesContext';
import { useData } from '@/shared/sync/DataProvider';
import { accountCreated, editionsFor } from './news';

/** undefined, solange das Profil noch nicht vom Server da ist */
export function useAccountCreated(): unknown {
  const { db, userId } = useData();
  return useLiveQuery(async () => accountCreated(await db.rows('profiles').get(userId)), [db, userId]);
}

export function useEditions() {
  const { canWrite } = useData();
  const createdAt = useAccountCreated();
  const modules = useModules();
  const { hidden } = useHiddenModules();
  return useMemo(
    () => editionsFor(createdAt, { write: canWrite, modules: new Set(modules.filter((m) => !hidden.has(m.id)).map((m) => m.id)) }),
    [createdAt, canWrite, modules, hidden],
  );
}
