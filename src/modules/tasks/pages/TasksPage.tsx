import { useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router';
import { ChevronRight, ListTodo, Plus, Search, SlidersHorizontal, SprayCan, Tags } from 'lucide-react';
import { selectClass } from '@/shared/catalog/ItemFields';
import { t } from '@/shared/i18n';
import { hasListBelow } from '@/shared/lib/homeEntry';
import { dayLabel } from '@/shared/lib/days';
import { useFadeOnChange } from '@/shared/lib/motion';
import { own } from '@/shared/lib/own';
import { useIsApp } from '@/shared/lib/useMediaQuery';
import { useToday } from '@/shared/lib/useToday';
import { cn } from '@/shared/lib/utils';
import { useHiddenModules } from '@/shared/modules/hiddenModules';
import { useData } from '@/shared/sync/DataProvider';
import { Button } from '@/shared/ui/button';
import { EmptyState } from '@/shared/ui/empty-state';
import { ListMotion } from '@/shared/ui/list-motion';
import { LoadingScreen } from '@/shared/ui/loading-screen';
import { PageHeader } from '@/shared/ui/page-header';
import { ReadOnlyNotice } from '@/shared/ui/read-only-notice';
import { CategoryFilter } from '../components/CategoryFilter';
import { CategoryManager } from '../components/CategoryManager';
import { DoneItem, TaskItem } from '../components/TaskItem';
import { SearchField, Section, ViewSwitch } from '../components/TaskList';
import { showError, useTaskEditor } from '../components/useTaskEditor';
import { CLEANING_MODULE_ID } from '../api';
import { dutyText } from '../data/duty';
import { useCategorySetup, useMineFilter, useTasks } from '../data/hooks';
import { createTask, EMPTY_TASK, type TaskInput } from '../data/repository';
import { TASK_TITLE_MAX } from '../data/tables';
import {
  cleaningWeek,
  doneDay,
  doneViews,
  groupTasks,
  inTab,
  matchesCategory,
  searchTab,
  TASK_VIEWS,
  validCategoryFilter,
  type CategoryFilter as Filter,
  type TaskViewName,
} from '../data/views';

const DONE_PAGE = 50;

/** Bis zum 2026-12-30 war der Putzplan ein Reiter dieser Seite: Alte Adressen führen in den eigenen Bereich */
const MOVED: Record<string, string> = { putzplan: 'bereiche', bereiche: 'verwalten' };

export default function TasksPage() {
  const { householdId } = useData();
  const [params] = useSearchParams();
  const moved = own(MOVED, params.get('ansicht'));
  if (moved) {
    const task = params.get('aufgabe');
    return <Navigate replace to={`/putzplan?ansicht=${moved}${task ? `&aufgabe=${encodeURIComponent(task)}` : ''}`} />;
  }
  // Beim Haushaltswechsel beginnt die Seite frisch (offenes Blatt, Suche)
  return <TasksContent key={householdId} />;
}

function TasksContent() {
  const { db, userId, householdId, households, canWrite } = useData();
  const data = useTasks();
  useCategorySetup();
  const today = useToday();
  const isApp = useIsApp();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const [onlyMine, setOnlyMine] = useMineFilter(householdId);
  const [query, setQuery] = useState(params.get('suche') ?? '');
  const [doneLimit, setDoneLimit] = useState(DONE_PAGE);
  const motion = useRef<ListMotion>(null);
  const cleaningVisible = !useHiddenModules().hidden.has(CLEANING_MODULE_ID);
  const editor = useTaskEditor(data, 'todos', motion, () => ({ ...EMPTY_TASK, due_on: today }));

  const wanted = params.get('ansicht');
  // „Demnächst“ gibt es seit dem 2026-12-30 nicht mehr, alles davon steht in „Alle“
  const view: TaskViewName = wanted === 'demnaechst' ? 'alle' : (TASK_VIEWS.find((name) => name === wanted) ?? 'heute');
  const fadeRef = useFadeOnChange<HTMLDivElement>(view);
  const open = useMemo(() => inTab(data?.open ?? [], 'todos'), [data?.open]);
  const todoCategories = useMemo(() => (data?.categories ?? []).filter((c) => !c.cleaning_area), [data?.categories]);
  const category = view === 'alle' ? validCategoryFilter(params.get('kategorie'), todoCategories) : null;
  const usedCategories = view === 'alle' ? todoCategories.filter((c) => c.id === category || open.some((v) => v.category?.id === c.id)) : [];
  // Gäste können nichts zugeteilt bekommen, für sie wäre der Filter immer leer
  const canFilterMine = editor.others && canWrite;
  const mineActive = canFilterMine && onlyMine;

  /** Ansicht und Kategorie-Filter stehen in der Adresse */
  const show = (name: TaskViewName | 'kategorien', filter: Filter = null, replace = true) =>
    setParams({ ansicht: name, ...(filter ? { kategorie: filter } : {}) }, { replace });

  if (!data) return <LoadingScreen label={t('module.tasks')} />;

  if (wanted === 'kategorien' && canWrite) {
    return (
      <CategoryManager
        areas={false}
        categories={data.categories}
        tasks={data.views}
        shared={editor.others}
        // Zurück zu Ansicht und Filter von vorher; bei direkt geöffneter Adresse gibt es kein Vorher
        onBack={() => (hasListBelow() ? navigate(-1) : show('heute'))}
      />
    );
  }

  /** Vorbelegung für Neues, passend zur Ansicht: So taucht es dort auf, wo man gerade ist */
  const startValues = (title: string): TaskInput => ({
    ...EMPTY_TASK,
    title,
    due_on: view === 'heute' ? today : null,
    assigned_to: mineActive ? data.myMembershipId : null,
    category_id: category === 'ohne' ? null : category,
  });

  // Gesucht wird im ganzen Bereich, unabhängig von Ansicht und Filter: Wer sucht, weiß meist nicht, wo es steht
  const search = query.trim();
  const allDone = doneViews(data.views, data.completions, data.names, data.myMembershipId);
  const found = search ? searchTab(data.views, allDone, 'todos', search) : null;
  const inPlan = search && cleaningVisible ? searchTab(data.views, allDone, 'putzplan', search) : null;

  const shownOpen = found ? found.open : open.filter((v) => (!mineActive || v.mine) && matchesCategory(v, category));
  const done = allDone.filter((d) => !d.task.category?.cleaning_area && (!mineActive || d.byMe));
  const doneToday = found || view !== 'heute' ? [] : done.filter((d) => doneDay(d) === today);
  const groups = view === 'erledigt' && !found ? [] : groupTasks(shownOpen, found || view === 'erledigt' ? 'alle' : view, today);
  const nothingYet = !data.views.some((v) => !v.category?.cleaning_area);
  const chores = canWrite && cleaningVisible && view === 'heute' && !found ? cleaningWeek(data.open, today).mine.length : 0;

  const showHistory = !found && view === 'erledigt';
  const doneList = showHistory ? done.slice(0, doneLimit) : [];
  const doneDays = [...new Set(doneList.map(doneDay))];
  const isEmpty = found ? !found.open.length && !found.done.length : view === 'erledigt' ? !done.length : !groups.length;

  return (
    <>
      <PageHeader
        title={t('module.tasks')}
        actions={
          canWrite ? (
            <Button variant="ghost" className="text-muted-foreground" onClick={() => show('kategorien', null, false)}>
              <Tags />
              {t('tasks.category.title')}
            </Button>
          ) : undefined
        }
      />
      <div className="flex pc:max-w-3xl flex-col gap-4">
        {data.views.length ? <SearchField accent="tasks" label={t('tasks.search.label')} value={query} onChange={setQuery} /> : null}

        {!canWrite ? <ReadOnlyNotice householdName={households.find((h) => h.id === householdId)?.name ?? ''} /> : null}

        {found ? null : (
          <>
            <ViewSwitch views={TASK_VIEWS.map((name) => ({ name, label: t(`tasks.view.${name}`) }))} active={view} onChange={show} />
            {canWrite && view !== 'erledigt' ? (
              <AddBar
                placeholder={t(`tasks.add.placeholder.${view}`)}
                onAdd={async (title) => {
                  editor.glide();
                  await createTask(db, { userId, householdId }, startValues(title));
                }}
                onDetails={(title) => editor.openNew(startValues(title))}
              />
            ) : null}
            <CategoryFilter
              categories={usedCategories}
              value={category}
              onChange={(filter) => show(view, filter)}
              mine={canFilterMine ? { active: onlyMine, onToggle: () => setOnlyMine(!onlyMine) } : null}
            />
          </>
        )}

        <div ref={fadeRef}>
          <ListMotion ref={motion} scope={JSON.stringify([view, category, mineActive, search])} className="flex flex-col gap-4">
            {groups.map((group) => (
              <Section key={group.key} title={t(`tasks.group.${group.key}`)} alert={group.key === 'overdue'}>
                {group.tasks.map((task) => (
                  <TaskItem
                    key={task.id}
                    task={task}
                    today={today}
                    hideDate={group.key === 'today' || group.key === 'tomorrow'}
                    showAssignee={editor.others}
                    readOnly={!canWrite}
                    onComplete={editor.complete}
                    onEdit={editor.edit}
                  />
                ))}
              </Section>
            ))}

            {isEmpty ? (
              nothingYet && !found ? (
                <EmptyState icon={ListTodo} accent="tasks" title={t('tasks.first.title')} text={canWrite ? t('tasks.first.text') : t('guest.emptyText')} />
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
                        show(view);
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
                  <DoneItem key={d.completion.id} done={d} readOnly={!canWrite} onReopen={editor.reopen} />
                ))}
              </Section>
            ) : null}

            {inPlan && (inPlan.open.length || inPlan.done.length) ? (
              <Button asChild variant="outline" className="self-start">
                <Link to={`/putzplan?suche=${encodeURIComponent(search)}`} replace={isApp}>
                  <Search />
                  {t('tasks.search.alsoPlan')}
                </Link>
              </Button>
            ) : null}

            {doneToday.length ? (
              <Section title={t('tasks.group.doneToday')}>
                {doneToday.map((d) => (
                  <DoneItem key={d.completion.id} done={d} readOnly={!canWrite} onReopen={editor.reopen} />
                ))}
              </Section>
            ) : null}

            {chores ? (
              <Link
                to="/putzplan"
                replace={isApp}
                className="flex min-h-14 items-center gap-3 rounded-2xl border border-border bg-card px-4 py-2 outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
              >
                <SprayCan aria-hidden className="size-5 shrink-0 text-mod-cleaning" />
                <span className="min-w-0 flex-1">
                  <span className="font-semibold">{t('module.cleaning')}:</span> {dutyText(data.onDuty, chores)}
                </span>
                <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
              </Link>
            ) : null}

            {doneDays.map((day) => (
              <Section key={day} title={dayLabel(day, today)}>
                {doneList
                  .filter((d) => doneDay(d) === day)
                  .map((d) => (
                    <DoneItem key={d.completion.id} done={d} readOnly={!canWrite} onReopen={editor.reopen} />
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
      {editor.sheet}
    </>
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
