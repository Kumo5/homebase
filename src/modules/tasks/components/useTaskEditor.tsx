import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { reportError, toUserMessage } from '@/shared/errors/errors';
import { t } from '@/shared/i18n';
import { useIsApp } from '@/shared/lib/useMediaQuery';
import { useToday } from '@/shared/lib/useToday';
import { useData } from '@/shared/sync/DataProvider';
import type { ListMotion } from '@/shared/ui/list-motion';
import { notify } from '@/shared/ui/notify';
import { toInput } from '../data/form';
import type { TasksData } from '../data/hooks';
import { canMakePrivate, completeTask, deleteTask, createTask, reopenTask, restoreTask, updateTask, type TaskInput } from '../data/repository';
import { assignableMembers, earliestDue, isCleaning, type DoneView, type TaskTab, type TaskView } from '../data/views';
import { TaskSheet, type SheetTarget } from './TaskSheet';

export function showError(error: unknown, context: string) {
  reportError(error, context);
  notify.error(toUserMessage(error));
}

/**
 * Abhaken, Anlegen, Bearbeiten und Löschen für „Aufgaben“ und „Putzplan“, dazu das Blatt (`sheet` mit zeichnen) und die einmaligen Adressen
 * `?aufgabe=<id>` (öffnet sie) und `?neu=…` (leeres Blatt mit `startNew`; null = noch nicht möglich, die Adresse wartet).
 */
export function useTaskEditor(data: TasksData | undefined, tab: TaskTab, motion: RefObject<ListMotion | null>, startNew: () => TaskInput | null) {
  const { db, userId, householdId, canWrite } = useData();
  const ctx = { userId, householdId };
  const today = useToday();
  const navigate = useNavigate();
  const isApp = useIsApp();
  const [params, setParams] = useSearchParams();
  const [target, setTarget] = useState<SheetTarget | null>(null);
  const members = useMemo(() => assignableMembers(data?.members ?? []), [data?.members]);
  const others = Boolean(data?.members.some((m) => !m.former && !m.isMe));
  /** Vor eigenen Änderungen: Die Liste darf gleich an ihren neuen Platz gleiten */
  const glide = () => motion.current?.arm();

  // Als Ref: Die Seite reicht bei jedem Zeichnen eine neue Funktion herein, als Abhängigkeit liefe der Effekt unten endlos
  const latestStart = useRef(startNew);
  useEffect(() => {
    latestStart.current = startNew;
  });
  const openId = params.get('aufgabe');
  const wantsNew = params.has('neu');
  useEffect(() => {
    if (!data || (!openId && !wantsNew)) return;
    const fresh = wantsNew ? latestStart.current() : null;
    if (canWrite) {
      const task = openId ? data.views.find((v) => v.id === openId) : null;
      if (task) setTarget({ task, start: toInput(task, new Set(members.map((m) => m.id))) });
      else if (fresh) setTarget({ task: null, start: fresh });
      else if (wantsNew) return;
    }
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.delete('aufgabe');
        next.delete('neu');
        return next;
      },
      { replace: true },
    );
  }, [data, members, openId, wantsNew, canWrite, setParams]);

  async function save(input: TaskInput, base: TaskInput, autoDate: boolean) {
    if (!target) return;
    glide();
    try {
      if (target.task) await updateTask(db, ctx, target.task.id, input, new Date(), base, autoDate);
      else await createTask(db, ctx, input);
      setTarget(null);
      // Durch die gewählte Kategorie in den anderen Bereich gewandert? Dann dorthin mitgehen, sonst wirkt sie verschwunden
      const cleaning = isCleaning({ category: data?.categories.find((c) => c.id === input.category_id) ?? null });
      if (cleaning !== (tab === 'putzplan')) void navigate(cleaning ? '/putzplan?ansicht=bereiche' : '/aufgaben?ansicht=alle', { replace: isApp });
    } catch (error) {
      showError(error, 'Aufgabe speichern');
    }
  }

  async function remove(task: TaskView) {
    glide();
    try {
      await deleteTask(db, ctx, task.id);
      setTarget(null);
      notify.undo(t('tasks.deleted', { title: task.title }), () => {
        glide();
        restoreTask(db, task.id).catch((e: unknown) => showError(e, 'Aufgabe wiederherstellen'));
      });
    } catch (error) {
      showError(error, 'Aufgabe löschen');
    }
  }

  const creatorId = target?.task?.created_by;
  const creator = !creatorId ? null : creatorId === userId ? t('tasks.by.me') : (data?.creators.get(creatorId) ?? null);

  return {
    glide,
    /** Gibt es in diesem Haushalt noch andere? */
    others,
    members,
    openNew: (start: TaskInput) => setTarget({ task: null, start }),
    edit: (task: TaskView) => setTarget({ task, start: toInput(task, new Set(members.map((m) => m.id))) }),
    complete: (task: TaskView) => {
      glide();
      completeTask(db, ctx, task.id, task.due_on).catch((e: unknown) => showError(e, 'Aufgabe abhaken'));
    },
    reopen: (d: DoneView) => {
      glide();
      reopenTask(db, ctx, d.completion.id).catch((e: unknown) => showError(e, 'Aufgabe wieder öffnen'));
    },
    sheet: data ? (
      <TaskSheet
        target={target}
        cleaning={tab === 'putzplan'}
        dutyOn={Boolean(data.onDuty)}
        today={today}
        earliest={earliestDue(target?.task ?? null, data.completions, today)}
        members={members}
        categories={data.categories}
        creatorName={others ? creator : null}
        shared={others}
        mayMakePrivate={target?.task ? canMakePrivate(target.task, userId) : true}
        onClose={() => setTarget(null)}
        onSave={save}
        onDelete={(task) => void remove(task)}
      />
    ) : null,
  };
}
