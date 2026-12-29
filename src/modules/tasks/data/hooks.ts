import { useCallback, useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { householdMembers, type HouseholdMember } from '@/shared/household/households';
import type { HomebaseDB } from '@/shared/db/database';
import { reportError } from '@/shared/errors/errors';
import { t } from '@/shared/i18n';
import { useToday } from '@/shared/lib/useToday';
import { useData } from '@/shared/sync/DataProvider';
import { activeCategories, ensureCategoryPresets } from './categories';
import { dutyOn } from './duty';
import type { CategoryRow, CompletionRow, DutyRow, TaskRow } from './tables';
import { assignableMembers, openTasks, toTaskViews, type TaskView } from './views';

export type TasksData = {
  views: TaskView[];
  open: TaskView[];
  completions: CompletionRow[];
  members: HouseholdMember[];
  /** nicht gelöschte, in ihrer Reihenfolge */
  categories: CategoryRow[];
  /** Mitgliedschaft → Anzeigename, auch von Ausgetretenen und gelöschten Konten */
  names: Map<string, string>;
  /** Konto → Anzeigename (für „Angelegt von“) */
  creators: Map<string, string>;
  myMembershipId: string | null;
  /** Wochendienst, wie er gespeichert ist (auch ausgeschaltet) */
  duty: DutyRow | null;
  /** wer diese Woche Dienst hat; null = Wochendienst aus */
  onDuty: HouseholdMember | null;
};

/** Alles für Seite und Kachel, live und nur aus dem aktiven Haushalt (docs/VISION.md 1a) */
export function useTasks(): TasksData | undefined {
  const { db, userId, householdId } = useData();
  const today = useToday();
  const raw = useLiveQuery(async () => {
    const inHousehold = (table: string) => db.rows(table).where('household_id').equals(householdId).toArray();
    const [tasks, completions, memberships, categories, duty, members] = await Promise.all([
      inHousehold('tasks'),
      inHousehold('task_completions'),
      inHousehold('household_members'),
      inHousehold('task_categories'),
      db.rows('cleaning_duty').get(householdId),
      householdMembers(db, householdId, userId),
    ]);
    return {
      householdId,
      tasks: tasks as TaskRow[],
      completions: completions as CompletionRow[],
      categories: activeCategories(categories as CategoryRow[]),
      memberships,
      members,
      duty: (duty as DutyRow | undefined) ?? null,
    };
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
    const views = toTaskViews(raw.tasks, raw.completions, raw.members, userId, raw.categories, { duty: raw.duty, today });
    const assignable = assignableMembers(raw.members);
    const onDuty = dutyOn(raw.duty, today, new Set(assignable.map((m) => m.id)));
    return {
      views,
      open: openTasks(views),
      completions: raw.completions,
      members: raw.members,
      categories: raw.categories,
      names,
      creators,
      myMembershipId: raw.members.find((m) => m.isMe)?.id ?? null,
      duty: raw.duty,
      onDuty: assignable.find((m) => m.id === onDuty) ?? null,
    };
  }, [raw, householdId, userId, today]);
}

/** Läuft je Datenbank, Haushalt nur einmal, auch wenn die Seite mehrfach geöffnet wird (wie im Vorrat) */
const setupRuns = new WeakMap<HomebaseDB, Map<string, Promise<unknown>>>();

/**
 * Erster Besuch: Kennt dieses Gerät noch keine Kategorien, erst den Server fragen (ein anderes Gerät hat sie vielleicht
 * schon angelegt), dann die Vorlagen anlegen. Gäste legen nichts an. Die Seite wartet nicht darauf.
 */
export function useCategorySetup(): void {
  const { db, userId, householdId, syncNow, canWrite } = useData();
  useEffect(() => {
    if (!canWrite) return;
    let runs = setupRuns.get(db);
    if (!runs) setupRuns.set(db, (runs = new Map()));
    if (runs.has(householdId)) return;
    const run = (async () => {
      const known = await db.rows('task_categories').where('household_id').equals(householdId).count();
      if (known) return;
      if (navigator.onLine) await syncNow().catch(() => undefined);
      await ensureCategoryPresets(db, { userId, householdId });
    })();
    runs.set(householdId, run);
    run.catch((error: unknown) => {
      runs.delete(householdId);
      reportError(error, 'Kategorien vorbereiten');
    });
  }, [db, userId, householdId, syncNow, canWrite]);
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
