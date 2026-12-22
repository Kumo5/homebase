import { useCallback, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { householdMembers, type HouseholdMember } from '@/shared/household/households';
import { t } from '@/shared/i18n';
import { useData } from '@/shared/sync/DataProvider';
import type { CompletionRow, TaskRow } from './tables';
import { openTasks, toTaskViews, type TaskView } from './views';

export type TasksData = {
  views: TaskView[];
  open: TaskView[];
  completions: CompletionRow[];
  members: HouseholdMember[];
  /** Mitgliedschaft → Anzeigename, auch von Ausgetretenen und gelöschten Konten */
  names: Map<string, string>;
  /** Konto → Anzeigename (für „Angelegt von“) */
  creators: Map<string, string>;
  myMembershipId: string | null;
};

/** Alles für Seite und Kachel, live und nur aus dem aktiven Haushalt (docs/VISION.md 1a) */
export function useTasks(): TasksData | undefined {
  const { db, userId, householdId } = useData();
  const raw = useLiveQuery(async () => {
    const inHousehold = (table: string) => db.rows(table).where('household_id').equals(householdId).toArray();
    const [tasks, completions, memberships, members] = await Promise.all([
      inHousehold('tasks'),
      inHousehold('task_completions'),
      inHousehold('household_members'),
      householdMembers(db, householdId, userId),
    ]);
    return { householdId, tasks: tasks as TaskRow[], completions: completions as CompletionRow[], memberships, members };
  }, [db, userId, householdId]);

  return useMemo(() => {
    // Beim Haushaltswechsel liefert die Abfrage kurz noch den alten Stand: nichts davon zeigen
    if (!raw || raw.householdId !== householdId) return undefined;
    const names = new Map<string, string>();
    for (const m of raw.memberships) {
      const name = typeof m.display_name === 'string' ? m.display_name.trim() : '';
      names.set(m.id, m.account_deleted_at ? t('members.former') : name || t('members.unnamed'));
    }
    const creators = new Map<string, string>();
    for (const m of raw.memberships) if (typeof m.user_id === 'string') creators.set(m.user_id, names.get(m.id)!);
    for (const m of raw.members) if (m.isMe && m.name) names.set(m.id, m.name);
    const views = toTaskViews(raw.tasks, raw.completions, raw.members, userId);
    return {
      views,
      open: openTasks(views),
      completions: raw.completions,
      members: raw.members,
      names,
      creators,
      myMembershipId: raw.members.find((m) => m.isMe)?.id ?? null,
    };
  }, [raw, householdId, userId]);
}

const key = (householdId: string) => `homebase.tasks.mine.${householdId}`;

/** Filter „Meine / Alle“: je Gerät und Haushalt gemerkt */
export function useMineFilter(householdId: string): [boolean, (mine: boolean) => void] {
  const [state, setState] = useState<Record<string, boolean>>({});
  const stored = useMemo(() => {
    try {
      return localStorage.getItem(key(householdId)) === '1';
    } catch {
      return false;
    }
  }, [householdId]);
  const set = useCallback(
    (mine: boolean) => {
      setState((prev) => ({ ...prev, [householdId]: mine }));
      try {
        localStorage.setItem(key(householdId), mine ? '1' : '0');
      } catch {
        // privater Modus: gilt dann nur bis zum Neuladen
      }
    },
    [householdId],
  );
  return [state[householdId] ?? stored, set];
}
