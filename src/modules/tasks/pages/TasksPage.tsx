import { useEffect, useId, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { useSearchParams } from 'react-router';
import { Check, ListTodo, Plus, Search, SlidersHorizontal, X } from 'lucide-react';
import { selectClass } from '@/shared/catalog/ItemFields';
import { reportError, toUserMessage } from '@/shared/errors/errors';
import { t } from '@/shared/i18n';
import { addDays, dayLabel } from '@/shared/lib/days';
import { useToday } from '@/shared/lib/useToday';
import { cn } from '@/shared/lib/utils';
import { useData } from '@/shared/sync/DataProvider';
import { Button } from '@/shared/ui/button';
import { EmptyState } from '@/shared/ui/empty-state';
import { LoadingScreen } from '@/shared/ui/loading-screen';
import { notify } from '@/shared/ui/notify';
import { PageHeader } from '@/shared/ui/page-header';
import { ReadOnlyNotice } from '@/shared/ui/read-only-notice';
import { DoneItem, TaskItem } from '../components/TaskItem';
import { TaskSheet, type SheetTarget } from '../components/TaskSheet';
import { useMineFilter, useTasks } from '../data/hooks';
import {
  canMakePrivate,
  completeTask,
  createTask,
  deleteTask,
  EMPTY_TASK,
  reopenTask,
  restoreTask,
  updateTask,
  type TaskInput,
} from '../data/repository';
import { TASK_TITLE_MAX } from '../data/tables';
import {
  assignableMembers,
  doneDay,
  doneViews,
  groupTasks,
  matchesSearch,
  TASK_VIEWS,
  type DoneView,
  type TaskView,
  type TaskViewName,
} from '../data/views';

const DONE_PAGE = 50;

function showError(error: unknown, context: string) {
  reportError(error, context);
  notify.error(toUserMessage(error));
}

export default function TasksPage() {
  const { householdId } = useData();
  // Beim Haushaltswechsel beginnt die Seite frisch (offenes Blatt, Suche)
  return <TasksContent key={householdId} />;
}

function TasksContent() {
  const { db, userId, householdId, households, canWrite } = useData();
  const ctx = { userId, householdId };
  const data = useTasks();
  const today = useToday();
  const [params, setParams] = useSearchParams();
  const [onlyMine, setOnlyMine] = useMineFilter(householdId);
  const [query, setQuery] = useState('');
  const [doneLimit, setDoneLimit] = useState(DONE_PAGE);
  const [sheet, setSheet] = useState<SheetTarget | null>(null);

  const wanted = params.get('ansicht') as TaskViewName | null;
  const view: TaskViewName = wanted && TASK_VIEWS.includes(wanted) ? wanted : 'heute';
  const members = useMemo(() => assignableMembers(data?.members ?? []), [data?.members]);
  const others = Boolean(data?.members.some((m) => !m.former && !m.isMe));
  // Gäste können nichts zugeteilt bekommen, für sie wäre der Filter immer leer
  const canFilterMine = others && canWrite;
  const mineActive = canFilterMine && onlyMine;

  /** Vorbelegung für Neues, passend zur Ansicht: So taucht es dort auf, wo man gerade ist */
  const startValues = (title = ''): TaskInput => ({
    ...EMPTY_TASK,
    title,
    due_on: view === 'heute' ? today : view === 'demnaechst' ? addDays(today, 1) : null,
    assigned_to: mineActive ? (data?.myMembershipId ?? null) : null,
  });

  // Einmalige Adressen von der Startseite: ?aufgabe=<id> öffnet sie, ?neu=aufgabe das leere Blatt
  const openId = params.get('aufgabe');
  const wantsNew = params.get('neu') === 'aufgabe';
  useEffect(() => {
    if (!data || (!openId && !wantsNew)) return;
    if (canWrite) {
      const task = openId ? data.views.find((v) => v.id === openId) : null;
      if (task) setSheet({ task, start: toInput(task) });
      else if (wantsNew) setSheet({ task: null, start: { ...EMPTY_TASK, due_on: today } });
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
  }, [data, openId, wantsNew, canWrite, today, setParams]);

  if (!data) return <LoadingScreen label={t('module.tasks')} />;

  const search = view === 'alle' || view === 'erledigt' ? query.trim() : '';
  const open = data.open.filter((v) => (!mineActive || v.mine) && matchesSearch(v, search));
  const done = doneViews(data.views, data.completions, data.names, data.myMembershipId).filter(
    (d) => (!mineActive || d.byMe) && matchesSearch(d.task, search),
  );
  const doneToday = done.filter((d) => doneDay(d) === today);
  const groups = view === 'erledigt' ? [] : groupTasks(open, view, today);
  const nothingYet = !data.views.length;

  const complete = (task: TaskView) => {
    completeTask(db, ctx, task.id, task.due_on).catch((e: unknown) => showError(e, 'Aufgabe abhaken'));
  };
  const reopen = (d: DoneView) => {
    reopenTask(db, ctx, d.completion.id).catch((e: unknown) => showError(e, 'Aufgabe wieder öffnen'));
  };
  const edit = (task: TaskView) => setSheet({ task, start: toInput(task) });

  async function save(input: TaskInput) {
    if (!sheet) return;
    try {
      if (sheet.task) await updateTask(db, ctx, sheet.task.id, input, new Date(), sheet.start);
      else await createTask(db, ctx, input);
      setSheet(null);
    } catch (error) {
      showError(error, 'Aufgabe speichern');
    }
  }

  async function remove(task: TaskView) {
    try {
      await deleteTask(db, ctx, task.id);
      setSheet(null);
      notify.undo(t('tasks.deleted', { title: task.title }), () => {
        restoreTask(db, task.id).catch((e: unknown) => showError(e, 'Aufgabe wiederherstellen'));
      });
    } catch (error) {
      showError(error, 'Aufgabe löschen');
    }
  }

  const doneList = view === 'erledigt' ? done.slice(0, doneLimit) : [];
  const doneDays = [...new Set(doneList.map(doneDay))];
  const isEmpty = view === 'erledigt' ? !done.length : !groups.length;
  const creatorId = sheet?.task?.created_by;
  const creator = !creatorId ? null : creatorId === userId ? t('tasks.by.me') : (data.creators.get(creatorId) ?? null);

  return (
    <>
      <PageHeader title={t('module.tasks')} />
      <div className="flex max-w-3xl flex-col gap-4">
        <div role="group" aria-label={t('tasks.view.label')} className="grid grid-cols-4 gap-1 rounded-xl bg-muted p-1">
          {TASK_VIEWS.map((name) => (
            <button
              key={name}
              type="button"
              aria-pressed={view === name}
              onClick={() => setParams(name === 'heute' ? {} : { ansicht: name }, { replace: true })}
              className={cn(
                'min-h-11 rounded-lg px-1 text-sm font-medium transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none',
                view === name ? 'bg-primary font-semibold text-primary-foreground' : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {t(`tasks.view.${name}`)}
            </button>
          ))}
        </div>

        {!canWrite ? (
          <ReadOnlyNotice householdName={households.find((h) => h.id === householdId)?.name ?? ''} />
        ) : view !== 'erledigt' ? (
          <AddBar
            placeholder={t(`tasks.add.placeholder.${view}`)}
            onAdd={async (title) => {
              await createTask(db, ctx, startValues(title));
            }}
            onDetails={(title) => setSheet({ task: null, start: startValues(title) })}
          />
        ) : null}

        {!nothingYet && (canFilterMine || view === 'alle' || view === 'erledigt') ? (
          <div className="flex items-center gap-2">
            {view === 'alle' || view === 'erledigt' ? <SearchField value={query} onChange={setQuery} /> : null}
            {canFilterMine ? (
              <button
                type="button"
                aria-pressed={onlyMine}
                onClick={() => setOnlyMine(!onlyMine)}
                className={cn(
                  'inline-flex h-11 shrink-0 items-center gap-1.5 rounded-full border px-4 text-[15px] font-medium transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none',
                  onlyMine ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card hover:bg-muted',
                )}
              >
                {onlyMine ? <Check aria-hidden className="size-4" /> : null}
                {t('tasks.onlyMine')}
              </button>
            ) : null}
          </div>
        ) : null}

        {groups.map((group) => (
          <Section key={group.key} title={t(`tasks.group.${group.key}`)} alert={group.key === 'overdue'}>
            {group.tasks.map((task) => (
              <TaskItem
                key={task.id}
                task={task}
                today={today}
                hideDate={group.key === 'today' || group.key === 'tomorrow'}
                showAssignee={others}
                readOnly={!canWrite}
                onComplete={complete}
                onEdit={edit}
              />
            ))}
          </Section>
        ))}

        {isEmpty ? (
          nothingYet ? (
            <EmptyState
              icon={ListTodo}
              accent="tasks"
              title={t('tasks.first.title')}
              text={canWrite ? t('tasks.first.text') : t('guest.emptyText')}
            />
          ) : (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl bg-muted px-4 py-3" role="status">
              <p className="flex-1 basis-48 text-muted-foreground">
                {search ? t('tasks.search.nothing', { query: search }) : mineActive ? t('tasks.empty.mine') : t(`tasks.empty.${view}`)}
              </p>
              {search || mineActive ? (
                <Button
                  variant="ghost"
                  className="-mr-2"
                  onClick={() => {
                    setQuery('');
                    setOnlyMine(false);
                  }}
                >
                  {t('tasks.empty.showAll')}
                </Button>
              ) : null}
            </div>
          )
        ) : null}

        {view === 'heute' && doneToday.length ? (
          <Section title={t('tasks.group.doneToday')}>
            {doneToday.map((d) => (
              <DoneItem key={d.completion.id} done={d} readOnly={!canWrite} onReopen={reopen} />
            ))}
          </Section>
        ) : null}

        {doneDays.map((day) => (
          <Section key={day} title={dayLabel(day, today)}>
            {doneList
              .filter((d) => doneDay(d) === day)
              .map((d) => (
                <DoneItem key={d.completion.id} done={d} readOnly={!canWrite} onReopen={reopen} />
              ))}
          </Section>
        ))}
        {view === 'erledigt' && done.length > doneLimit ? (
          <Button variant="outline" className="self-start" onClick={() => setDoneLimit((n) => n + DONE_PAGE)}>
            {t('tasks.done.older')}
          </Button>
        ) : null}
      </div>

      <TaskSheet
        target={sheet}
        today={today}
        members={members}
        creatorName={others ? creator : null}
        shared={others}
        mayMakePrivate={sheet?.task ? canMakePrivate(sheet.task, userId) : true}
        onClose={() => setSheet(null)}
        onSave={save}
        onDelete={(task) => void remove(task)}
      />
    </>
  );
}

function toInput(task: TaskView): TaskInput {
  return {
    title: task.title,
    notes: task.notes,
    due_on: task.due_on,
    due_time: task.due_time?.slice(0, 5) ?? null,
    recurrence: task.recurrence,
    // Wer nicht mehr dabei ist, zählt als „niemand“
    assigned_to: task.assignee?.id ?? null,
    visibility: task.visibility,
  };
}

function Section({ title, alert, children }: { title: string; alert?: boolean; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="flex flex-col gap-2">
      <h2 id={id} className={cn('px-1 text-sm font-semibold', alert ? 'text-destructive' : 'text-muted-foreground')}>
        {title}
      </h2>
      <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">{children}</ul>
    </section>
  );
}

function SearchField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return (
    <div className="relative min-w-0 flex-1">
      <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
      <input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-label={t('tasks.search.label')}
        placeholder={t('tasks.search.placeholder')}
        enterKeyHint="search"
        className={cn(selectClass, 'pr-11 pl-9 [&::-webkit-search-cancel-button]:hidden')}
      />
      {value ? (
        <button
          type="button"
          onClick={() => onChange('')}
          aria-label={t('tasks.search.clear')}
          className="absolute top-0 right-0 flex size-11 items-center justify-center rounded-lg text-muted-foreground hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
        >
          <X aria-hidden className="size-4" />
        </button>
      ) : null}
    </div>
  );
}

/** Schnell anlegen: Titel tippen, Enter. Der Knopf daneben öffnet das Blatt mit Datum, Wiederholung usw. */
function AddBar({
  placeholder,
  onAdd,
  onDetails,
}: {
  placeholder: string;
  onAdd: (title: string) => Promise<void>;
  onDetails: (title: string) => void;
}) {
  const [title, setTitle] = useState('');
  async function submit(event: FormEvent) {
    event.preventDefault();
    const value = title.trim();
    if (!value) return;
    setTitle('');
    try {
      await onAdd(value);
    } catch (error) {
      setTitle(value);
      showError(error, 'Aufgabe anlegen');
    }
  }
  return (
    <form onSubmit={(e) => void submit(e)} className="flex gap-2">
      <input
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        maxLength={TASK_TITLE_MAX}
        aria-label={t('tasks.add.label')}
        placeholder={placeholder}
        autoComplete="off"
        enterKeyHint="done"
        className={cn(selectClass, 'min-w-0 flex-1')}
      />
      <Button
        type="button"
        variant="outline"
        size="icon"
        aria-label={t('tasks.add.details')}
        onClick={() => {
          onDetails(title);
          setTitle('');
        }}
      >
        <SlidersHorizontal />
      </Button>
      <Button type="submit" size="icon" aria-label={t('tasks.add.submit')} disabled={!title.trim()}>
        <Plus />
      </Button>
    </form>
  );
}
