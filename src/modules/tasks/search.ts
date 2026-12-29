import { householdMembers } from '@/shared/household/households';
import { t } from '@/shared/i18n';
import { dayLabel } from '@/shared/lib/days';
import type { SearchEntry, SearchProvider } from '@/shared/search/types';
import { activeCategories } from './data/categories';
import type { CategoryRow, CompletionRow, DutyRow, TaskRow } from './data/tables';
import { compareTasks, doneDay, doneViews, inTab, openTasks, toTaskViews, type TaskTab, type TaskView } from './data/views';

/** Offene Aufgaben (oder Putzaufgaben) nach Termin, dahinter Erledigtes. Gäste landen in der passenden Ansicht, bei ihnen öffnet sich kein Blatt. */
export const searchIn = (tab: TaskTab): SearchProvider => async ({ db, userId, householdId, personal, today }) => {
  const rows = (table: string) => db.rows(table).where('household_id').equals(householdId).toArray();
  const [tasks, completionRows, categories, duty, members] = await Promise.all([
    rows('tasks'),
    rows('task_completions'),
    rows('task_categories'),
    db.rows('cleaning_duty').get(householdId),
    householdMembers(db, householdId, userId),
  ]);
  const completions = completionRows as CompletionRow[];
  const week = { duty: (duty as DutyRow | undefined) ?? null, today };
  const views = inTab(toTaskViews(tasks as TaskRow[], completions, members, userId, activeCategories(categories as CategoryRow[]), week), tab);
  const cleaning = tab === 'putzplan';

  const entry = (task: TaskView, detail: (string | null)[]): SearchEntry => ({
    id: task.id,
    title: task.title,
    detail: detail.filter(Boolean).join(', '),
    fields: [
      ...(task.notes ? [{ label: t('search.note'), text: task.notes }] : []),
      ...(task.category ? [{ label: t(cleaning ? 'search.tasks.area' : 'search.category'), text: task.category.name }] : []),
    ],
    isPrivate: !personal && task.visibility === 'private',
    late: task.done,
    to: `${cleaning ? '/putzplan?ansicht=bereiche' : `/aufgaben?ansicht=${task.done ? 'erledigt' : 'alle'}`}&aufgabe=${task.id}`,
  });

  const doneOn = new Map<string, string>();
  for (const d of doneViews(views, completions, new Map(), null)) if (!doneOn.has(d.task.id)) doneOn.set(d.task.id, doneDay(d));
  const done = views.filter((v) => v.done).sort((a, b) => (doneOn.get(b.id) ?? '').localeCompare(doneOn.get(a.id) ?? ''));
  return [
    ...openTasks(views)
      .sort(compareTasks)
      .map((task) =>
        entry(task, [
          task.due_on ? dayLabel(task.due_on, today) : t('search.tasks.undated'),
          task.due_time ? t('tasks.time', { time: task.due_time.slice(0, 5) }) : null,
          task.assignee ? (task.assignee.isMe ? t('tasks.you') : task.assignee.name) : null,
        ]),
      ),
    ...done.map((task) => entry(task, [doneOn.has(task.id) ? t('search.tasks.doneOn', { day: dayLabel(doneOn.get(task.id)!, today) }) : t('search.tasks.done')])),
  ];
};

export const search = searchIn('todos');
