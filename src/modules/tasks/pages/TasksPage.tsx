import { useEffect, useId, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { ListTodo, Plus, Search, SlidersHorizontal, Tags, X } from 'lucide-react';
import { selectClass } from '@/shared/catalog/ItemFields';
import { reportError, toUserMessage } from '@/shared/errors/errors';
import { t } from '@/shared/i18n';
import { hasListBelow } from '@/shared/lib/homeEntry';
import { addDays, dayLabel } from '@/shared/lib/days';
import { useFadeOnChange } from '@/shared/lib/motion';
import { useToday } from '@/shared/lib/useToday';
import { cn } from '@/shared/lib/utils';
import { useData } from '@/shared/sync/DataProvider';
import { Button } from '@/shared/ui/button';
import { EmptyState } from '@/shared/ui/empty-state';
import { ListMotion } from '@/shared/ui/list-motion';
import { LoadingScreen } from '@/shared/ui/loading-screen';
import { notify } from '@/shared/ui/notify';
import { PageHeader } from '@/shared/ui/page-header';
import { ReadOnlyNotice } from '@/shared/ui/read-only-notice';
import { CategoryFilter } from '../components/CategoryFilter';
import { CategoryManager } from '../components/CategoryManager';
import { CleaningPlan } from '../components/CleaningPlan';
import { DoneItem, TaskItem } from '../components/TaskItem';
import { TaskSheet, type SheetTarget } from '../components/TaskSheet';
import { TaskTabs } from '../components/TaskTabs';
import { lastTab, rememberTab, useCategorySetup, useMineFilter, useTasks } from '../data/hooks';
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
import { TASK_TITLE_MAX, type CategoryRow } from '../data/tables';
import {
  assignableMembers,
  cleaningPlan,
  doneDay,
  earliestDue,
  doneViews,
  groupTasks,
  isCleaning,
  matchesCategory,
  openTasks,
  searchTab,
  tabOf,
  TASK_VIEWS,
  tileTasks,
  validCategoryFilter,
  type CategoryFilter as Filter,
  type DoneView,
  type TaskTab,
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
  useCategorySetup();
  const today = useToday();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const [onlyMine, setOnlyMine] = useMineFilter(householdId);
  const [query, setQuery] = useState('');
  const [history, setHistory] = useState(false);
  const [doneLimit, setDoneLimit] = useState(DONE_PAGE);
  const [sheet, setSheet] = useState<SheetTarget | null>(null);
  const motion = useRef<ListMotion>(null);
  /** Vor eigenen Änderungen: Die Liste darf gleich an ihren neuen Platz gleiten */
  const glide = () => motion.current?.arm();

  const wanted = params.get('ansicht');
  const managing = wanted === 'kategorien' || wanted === 'bereiche';
  const named = TASK_VIEWS.some((name) => name === wanted) || wanted === 'kategorien';
  // Nennt die Adresse keine Ansicht (Startseite, Seitenleiste), gilt der zuletzt gewählte Reiter. Gespeichertes nur beim Öffnen
  // lesen: Ein zweites Fenster soll diese Seite nicht umschalten.
  const [remembered, setRemembered] = useState(lastTab);
  const tab: TaskTab = named ? 'todos' : wanted === 'putzplan' || wanted === 'bereiche' ? 'putzplan' : remembered;
  const plan = tab === 'putzplan';
  useEffect(() => {
    setRemembered(tab);
    rememberTab(tab);
  }, [tab]);
  const tabRef = useFadeOnChange<HTMLDivElement>(tab);
  const view: TaskViewName = TASK_VIEWS.find((name) => name === wanted) ?? 'heute';
  const todoCategories = useMemo(() => (data?.categories ?? []).filter((c) => !c.cleaning_area), [data?.categories]);
  const category = plan ? null : validCategoryFilter(params.get('kategorie'), todoCategories);
  const members = useMemo(() => assignableMembers(data?.members ?? []), [data?.members]);
  const others = Boolean(data?.members.some((m) => !m.former && !m.isMe));
  // Gäste können nichts zugeteilt bekommen, für sie wäre der Filter immer leer
  const canFilterMine = others && canWrite;
  const mineActive = canFilterMine && onlyMine;

  /** Ansicht und Kategorie-Filter stehen in der Adresse */
  const show = (name: TaskViewName | 'putzplan' | 'kategorien' | 'bereiche', filter: Filter = category, replace = true) =>
    setParams({ ansicht: name, ...(filter ? { kategorie: filter } : {}) }, { replace });
  const showTab = (next: TaskTab) => {
    if (next !== tab) show(next === 'putzplan' ? 'putzplan' : 'heute', null);
  };

  /** Vorbelegung für Neues, passend zur Ansicht: So taucht es dort auf, wo man gerade ist */
  const startValues = (title = ''): TaskInput => ({
    ...EMPTY_TASK,
    title,
    due_on: view === 'heute' ? today : view === 'demnaechst' ? addDays(today, 1) : null,
    assigned_to: mineActive ? (data?.myMembershipId ?? null) : null,
    category_id: category === 'ohne' ? null : category,
  });
  const newCleaning = (area: CategoryRow) =>
    setSheet({
      task: null,
      start: { ...EMPTY_TASK, due_on: today, recurrence: 'FREQ=WEEKLY', repeat_mode: 'after_done', category_id: area.id },
    });

  // Einmalige Adressen von der Startseite: ?aufgabe=<id> öffnet sie, ?neu=aufgabe das leere Blatt
  const openId = params.get('aufgabe');
  const wantsNew = params.get('neu') === 'aufgabe';
  useEffect(() => {
    if (!data || (!openId && !wantsNew)) return;
    if (canWrite) {
      const task = openId ? data.views.find((v) => v.id === openId) : null;
      if (task) setSheet({ task, start: toInput(task, new Set(members.map((m) => m.id))) });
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
  }, [data, members, openId, wantsNew, canWrite, today, setParams]);

  if (!data) return <LoadingScreen label={t('module.tasks')} />;

  if (managing && canWrite) {
    return (
      <CategoryManager
        key={tab}
        areas={plan}
        categories={data.categories}
        tasks={data.views}
        shared={others}
        // Zurück zu Ansicht und Filter von vorher; bei direkt geöffneter Adresse gibt es kein Vorher
        onBack={() => (hasListBelow() ? navigate(-1) : show(plan ? 'putzplan' : 'heute', null))}
      />
    );
  }

  // Gesucht wird im ganzen Reiter, unabhängig von Ansicht und Filter: Wer sucht, weiß meist nicht, wo es steht
  const search = query.trim();
  const allDone = doneViews(data.views, data.completions, data.names, data.myMembershipId);
  const found = search ? searchTab(data.views, allDone, tab, search) : null;
  const otherTab: TaskTab = plan ? 'todos' : 'putzplan';
  const foundElsewhere = search ? searchTab(data.views, allDone, otherTab, search) : null;
  const alsoElsewhere = Boolean(foundElsewhere && (foundElsewhere.open.length || foundElsewhere.done.length));

  const inTab = data.open.filter((v) => tabOf(v) === tab);
  const open = found ? found.open : plan ? inTab : inTab.filter((v) => (!mineActive || v.mine) && matchesCategory(v, category));
  const done = found
    ? found.done
    : allDone.filter((d) => tabOf(d.task) === tab && (plan || ((!mineActive || d.byMe) && matchesCategory(d.task, category))));
  const doneToday = found ? [] : done.filter((d) => doneDay(d) === today);
  const groups = plan || (view === 'erledigt' && !found) ? [] : groupTasks(open, found || view === 'erledigt' ? 'alle' : view, today);
  const areas = plan
    ? cleaningPlan(open, data.completions, data.categories, data.views).filter((a) => !found || a.tasks.length > 0)
    : [];
  const nothingYet = !data.views.some((v) => tabOf(v) === tab);
  const due = (which: TaskTab) => tileTasks(openTasks(data.views).filter((v) => tabOf(v) === which), today).length > 0;

  const complete = (task: TaskView) => {
    glide();
    completeTask(db, ctx, task.id, task.due_on).catch((e: unknown) => showError(e, 'Aufgabe abhaken'));
  };
  const reopen = (d: DoneView) => {
    glide();
    reopenTask(db, ctx, d.completion.id).catch((e: unknown) => showError(e, 'Aufgabe wieder öffnen'));
  };
  const toggleHistory = () => {
    glide();
    setHistory(!history);
  };
  const edit = (task: TaskView) => setSheet({ task, start: toInput(task, new Set(members.map((m) => m.id))) });

  async function save(input: TaskInput, base: TaskInput, autoDate: boolean) {
    if (!sheet) return;
    glide();
    try {
      if (sheet.task) await updateTask(db, ctx, sheet.task.id, input, new Date(), base, autoDate);
      else await createTask(db, ctx, input);
      setSheet(null);
      // Durch die gewählte Kategorie in den anderen Reiter gewandert? Dann dorthin mitgehen, sonst wirkt sie verschwunden
      const target = isCleaning({ category: data?.categories.find((c) => c.id === input.category_id) ?? null }) ? 'putzplan' : 'todos';
      if (target !== tab) {
        setQuery('');
        show(target === 'putzplan' ? 'putzplan' : 'alle', null);
      }
    } catch (error) {
      showError(error, 'Aufgabe speichern');
    }
  }

  async function remove(task: TaskView) {
    glide();
    try {
      await deleteTask(db, ctx, task.id);
      setSheet(null);
      notify.undo(t('tasks.deleted', { title: task.title }), () => {
        glide();
        restoreTask(db, task.id).catch((e: unknown) => showError(e, 'Aufgabe wiederherstellen'));
      });
    } catch (error) {
      showError(error, 'Aufgabe löschen');
    }
  }

  const showHistory = !found && (plan ? history : view === 'erledigt');
  const doneList = showHistory ? done.slice(0, doneLimit) : [];
  const doneDays = [...new Set(doneList.map(doneDay))];
  const isEmpty = found
    ? !found.open.length && !found.done.length
    : plan
      ? !areas.length
      : view === 'erledigt'
        ? !done.length
        : !groups.length;
  const creatorId = sheet?.task?.created_by;
  const creator = !creatorId ? null : creatorId === userId ? t('tasks.by.me') : (data.creators.get(creatorId) ?? null);

  return (
    <>
      <PageHeader
        title={t('module.tasks')}
        actions={
          canWrite ? (
            <Button variant="ghost" className="text-muted-foreground" onClick={() => show(plan ? 'bereiche' : 'kategorien', null, false)}>
              <Tags />
              {t(plan ? 'tasks.area.title' : 'tasks.category.title')}
            </Button>
          ) : undefined
        }
      />
      <div className="flex pc:max-w-3xl flex-col gap-4">
        <TaskTabs active={tab} due={{ todos: due('todos'), putzplan: due('putzplan') }} onChange={showTab} />
        <div ref={tabRef} className="flex flex-col gap-4">
          {data.views.length ? <SearchField tab={tab} value={query} onChange={setQuery} /> : null}

          {!canWrite ? <ReadOnlyNotice householdName={households.find((h) => h.id === householdId)?.name ?? ''} /> : null}

          {plan || found ? null : (
            <>
              <div role="group" aria-label={t('tasks.view.label')} className="grid grid-cols-4 gap-1 rounded-xl bg-muted p-1">
                {TASK_VIEWS.map((name) => (
                  <button
                    key={name}
                    type="button"
                    aria-pressed={view === name}
                    onClick={() => show(name)}
                    className={cn(
                      'min-h-11 rounded-lg px-1 text-sm font-medium transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none',
                      view === name ? 'bg-primary font-semibold text-primary-foreground' : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    {t(`tasks.view.${name}`)}
                  </button>
                ))}
              </div>
              {canWrite && view !== 'erledigt' ? (
                <AddBar
                  placeholder={t(`tasks.add.placeholder.${view}`)}
                  onAdd={async (title) => {
                    glide();
                    await createTask(db, ctx, startValues(title));
                  }}
                  onDetails={(title) => setSheet({ task: null, start: startValues(title) })}
                />
              ) : null}
              <CategoryFilter
                categories={todoCategories}
                value={category}
                onChange={(filter) => show(view, filter)}
                mine={canFilterMine ? { active: onlyMine, onToggle: () => setOnlyMine(!onlyMine) } : null}
              />
            </>
          )}

          <ListMotion ref={motion} scope={JSON.stringify([tab, view, category, mineActive, search])} className="flex flex-col gap-4">
            {areas.length ? (
              <CleaningPlan
                areas={areas}
                today={today}
                names={data.names}
                myMembershipId={data.myMembershipId}
                showAssignee={others}
                readOnly={!canWrite}
                onComplete={complete}
                onEdit={edit}
                onNew={newCleaning}
              />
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
              plan && !found ? (
                <p className="rounded-xl bg-muted px-4 py-3 text-muted-foreground">{t('tasks.plan.none')}</p>
              ) : nothingYet && !found ? (
                <EmptyState
                  icon={ListTodo}
                  accent="tasks"
                  title={t('tasks.first.title')}
                  text={canWrite ? t('tasks.first.text') : t('guest.emptyText')}
                />
              ) : (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl bg-muted px-4 py-3" role="status">
                  <p className="flex-1 basis-48 text-muted-foreground">
                    {search ? t('tasks.search.nothing', { query: search }) : mineActive ? t('tasks.empty.mine') : category ? t('tasks.empty.category') : t(`tasks.empty.${view}`)}
                  </p>
                  {search || mineActive || category ? (
                    <Button
                      variant="ghost"
                      className="-mr-2"
                      onClick={() => {
                        setQuery('');
                        if (found) return;
                        setOnlyMine(false);
                        show(view, null);
                      }}
                    >
                      {t(found ? 'tasks.search.clear' : 'tasks.empty.showAll')}
                    </Button>
                  ) : null}
                </div>
              )
            ) : null}

            {found?.done.length ? (
              <Section title={t('tasks.search.done')}>
                {found.done.slice(0, DONE_PAGE).map((d) => (
                  <DoneItem key={d.completion.id} done={d} readOnly={!canWrite} onReopen={reopen} />
                ))}
              </Section>
            ) : null}

            {alsoElsewhere ? (
              <Button variant="outline" className="self-start" onClick={() => showTab(otherTab)}>
                <Search />
                {t(plan ? 'tasks.search.alsoTodos' : 'tasks.search.alsoPlan')}
              </Button>
            ) : null}

            {(plan ? !history : view === 'heute') && doneToday.length ? (
              <Section title={t('tasks.group.doneToday')}>
                {doneToday.map((d) => (
                  <DoneItem key={d.completion.id} done={d} readOnly={!canWrite} onReopen={reopen} />
                ))}
              </Section>
            ) : null}

            {plan && !found && done.length > (history ? 0 : doneToday.length) ? (
              <Button variant="ghost" className="self-start text-muted-foreground" aria-expanded={history} onClick={toggleHistory}>
                {t(history ? 'tasks.plan.historyHide' : 'tasks.plan.history')}
              </Button>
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
            {showHistory && done.length > doneLimit ? (
              <Button variant="outline" className="self-start" onClick={() => setDoneLimit((n) => n + DONE_PAGE)}>
                {t('tasks.done.older')}
              </Button>
            ) : null}
          </ListMotion>
        </div>
      </div>

      <TaskSheet
        target={sheet}
        today={today}
        earliest={earliestDue(sheet?.task ?? null, data.completions, today)}
        members={members}
        categories={data.categories}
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

function toInput(task: TaskView, active: ReadonlySet<string>): TaskInput {
  const rotation = (task.rotation ?? []).filter((id) => active.has(id));
  return {
    title: task.title,
    notes: task.notes,
    due_on: task.due_on,
    due_time: task.due_time?.slice(0, 5) ?? null,
    recurrence: task.recurrence,
    // Wer nicht mehr dabei ist, zählt als „niemand“
    assigned_to: task.assignee?.id ?? null,
    visibility: task.visibility,
    category_id: task.category?.id ?? null,
    repeat_mode: task.repeat_mode ?? null,
    // Nur wer noch dabei ist; bleibt höchstens einer übrig, ist es keine Runde mehr
    rotation: rotation.length > 1 ? rotation : null,
  };
}

function Section({ title, alert, children }: { title: string; alert?: boolean; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="flex flex-col gap-2">
      <h2 id={id} className={cn('px-1 text-sm font-semibold', alert ? 'text-destructive' : 'text-muted-foreground')}>
        {title}
      </h2>
      <ul data-motion-card className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">{children}</ul>
    </section>
  );
}

/** Immer sichtbar unter den Reitern */
function SearchField({ tab, value, onChange }: { tab: TaskTab; value: string; onChange: (value: string) => void }) {
  return (
    <div className="relative">
      <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-5 -translate-y-1/2 text-mod-tasks" />
      <input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-label={t('tasks.search.label')}
        placeholder={t(`tasks.search.placeholder.${tab}`)}
        enterKeyHint="search"
        className={cn(selectClass, 'pr-11 pl-11 [&::-webkit-search-cancel-button]:hidden')}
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
