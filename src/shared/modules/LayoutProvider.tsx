import { createContext, useCallback, useContext, useMemo, type ReactNode } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { reportError, toUserMessage } from '@/shared/errors/errors';
import { useData } from '@/shared/sync/DataProvider';
import { notify } from '@/shared/ui/notify';
import { changeLayout, readLayout, type Layout } from './layout';

type LayoutContextValue = {
  layout: Layout;
  /** ändert die Anordnung im eigenen Profil (auch als Gast erlaubt, betrifft nur einen selbst) */
  change: (change: (current: Layout) => Partial<Layout>) => void;
};

const LayoutContext = createContext<LayoutContextValue | null>(null);

/**
 * Anordnung von Startseite, Handy-Leiste und Seitenleiste. Die Kinder erscheinen erst, wenn sie gelesen ist (wenige Millisekunden),
 * sonst wäre beim Start kurz die Standard-Reihenfolge zu sehen.
 */
export function LayoutProvider({ children }: { children: ReactNode }) {
  const { db, userId } = useData();
  const layout = useLiveQuery(async () => readLayout((await db.rows('profiles').get(userId))?.settings), [db, userId]);

  const change = useCallback<LayoutContextValue['change']>(
    (next) => {
      changeLayout(db, userId, next).catch((error: unknown) => {
        reportError(error, 'Anordnung');
        notify.error(toUserMessage(error));
      });
    },
    [db, userId],
  );

  const value = useMemo(() => (layout ? { layout, change } : null), [layout, change]);
  return value ? <LayoutContext.Provider value={value}>{children}</LayoutContext.Provider> : null;
}

export function useLayout(): LayoutContextValue {
  const value = useContext(LayoutContext);
  if (!value) throw new Error('useLayout außerhalb von LayoutProvider');
  return value;
}
