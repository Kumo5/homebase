import { atEnd, byName, icon, pastTime, text, textOrNull } from '@/shared/import/read';
import { Blocked, type FileRow, type ImportRules, type ReadContext } from '@/shared/import/types';
import { isDay } from '@/shared/lib/days';
import { parseRecurrence } from '@/shared/recurrence/recurrence';
import { categoryPresetRows } from './categories';
import { effectiveDue, liveCompletions, type ActiveMembers, type LiveCompletions } from './due';
import { CATEGORY_NAME_MAX, TASK_NOTES_MAX, TASK_TITLE_MAX, type CompletionRow } from './tables';

type Done = { live: LiveCompletions; active: ActiveMembers };
const cache = new WeakMap<ReadContext, Done>();

/** Was in der Datei abgehakt war und wer dort dran sein konnte */
function doneIn(ctx: ReadContext): Done {
  let done = cache.get(ctx);
  if (!done) {
    // Höchstens jetzt erledigt: Ein Zeitpunkt in ferner Zukunft ließe die Terminrechnung endlos laufen
    const completions = ctx.rows('task_completions').flatMap((c) => {
      const completed_at = pastTime(c.completed_at, ctx.now);
      return !c.deleted_at && completed_at && (c.due_on == null || isDay(c.due_on)) ? [{ ...c, completed_at }] : [];
    });
    done = {
      live: liveCompletions(completions as unknown as CompletionRow[]),
      active: new Set(ctx.rows('household_members').flatMap((m) => (!m.deleted_at && m.role !== 'guest' ? [m.id] : []))),
    };
    cache.set(ctx, done);
  }
  return done;
}

const list = (value: unknown): string[] => (Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : []);

/**
 * Termin und Person, wie sie die App zuletzt gezeigt hat: Der Erledigt-Verlauf kommt nicht mit, deshalb darf kein schon
 * abgehakter Termin übernommen werden, sonst stünde Erledigtes wieder offen da.
 */
function dueAndPerson(row: FileRow, ctx: ReadContext) {
  const recurrence = row.recurrence ?? null;
  const dueOn = row.due_on ?? null;
  if ((dueOn !== null && !isDay(dueOn)) || (recurrence !== null && (typeof recurrence !== 'string' || !parseRecurrence(recurrence)))) throw new Blocked('broken');
  const { live, active } = doneIn(ctx);
  const rotation = list(row.rotation);
  const due = effectiveDue(
    {
      id: row.id,
      due_on: dueOn,
      recurrence,
      repeat_mode: row.repeat_mode === 'after_done' ? 'after_done' : null,
      rotation: rotation.length ? rotation : null,
      assigned_to: typeof row.assigned_to === 'string' ? row.assigned_to : null,
    },
    live,
    active,
  );
  if (due.done) throw new Blocked('done');
  if (row.visibility === 'private') return { recurrence, due_on: due.due_on, assigned_to: null, rotation: null };
  // Nur wer im Ziel dabei ist; reihum braucht mindestens zwei
  const round = [...new Set(rotation.flatMap((id) => ctx.member(id) ?? []))];
  const person = ctx.member(due.assigned_to);
  if (round.length < 2) return { recurrence, due_on: due.due_on, assigned_to: person, rotation: null };
  return { recurrence, due_on: due.due_on, assigned_to: person && round.includes(person) ? person : round[0]!, rotation: round };
}

export const importRules: ImportRules = {
  task_categories: {
    area: 'module.tasks',
    one: 'import.table.taskCategory',
    many: 'import.table.taskCategories',
    read: (row) => ({
      name: text(row.name, CATEGORY_NAME_MAX),
      icon: icon(row.icon),
      color: row.color,
      cleaning_area: row.cleaning_area === true,
      sort_order: 0,
    }),
    // „Küche“ als Bereich im Putzplan ist etwas anderes als eine Kategorie „Küche“
    sameName: (row) => `${row.cleaning_area ? 'p' : 'k'}:${byName(row)}`,
    place: atEnd,
    seed: categoryPresetRows,
  },
  tasks: {
    area: 'module.tasks',
    one: 'import.table.task',
    many: 'import.table.tasks',
    read: (row, ctx) => ({
      title: text(row.title, TASK_TITLE_MAX),
      notes: textOrNull(row.notes, TASK_NOTES_MAX),
      ...dueAndPerson(row, ctx),
      due_time: row.due_time ?? null,
      repeat_mode: row.repeat_mode ?? null,
      category_id: row.category_id ?? null,
      visibility: row.visibility,
      moved_to_private: false,
    }),
  },
};
