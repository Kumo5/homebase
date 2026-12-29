import { useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { CalendarClock, ChevronRight, Plus, SlidersHorizontal } from 'lucide-react';
import {
  CategoryManager,
  cleaningPlan,
  cleaningWeek,
  doneDay,
  doneViews,
  DoneItem,
  dutyOn,
  EMPTY_TASK,
  inTab,
  isCleaning,
  mondayOf,
  SearchField,
  searchTab,
  Section,
  TaskItem,
  useCategorySetup,
  useTaskEditor,
  useTasks,
  ViewSwitch,
  type TaskInput,
  type TaskView,
} from '@/modules/tasks/api';
import { t } from '@/shared/i18n';
import { addDays, dayLabel } from '@/shared/lib/days';
import { hasListBelow } from '@/shared/lib/homeEntry';
import { useFadeOnChange } from '@/shared/lib/motion';
import { useToday } from '@/shared/lib/useToday';
import { useData } from '@/shared/sync/DataProvider';
import { Button } from '@/shared/ui/button';
import { ListMotion } from '@/shared/ui/list-motion';
import { LoadingScreen } from '@/shared/ui/loading-screen';
import { PageHeader } from '@/shared/ui/page-header';
import { ReadOnlyNotice } from '@/shared/ui/read-only-notice';
import { CleaningPlan } from '../components/CleaningPlan';
import { dutyLine, memberName } from '../components/describe';
import { DutySheet } from '../components/DutySheet';

const VIEWS = ['woche', 'bereiche'] as const;
type View = (typeof VIEWS)[number];
const DONE_PAGE = 50;

export default function CleaningPage() {
  const { householdId } = useData();
  // Beim Haushaltswechsel beginnt die Seite frisch (offenes Blatt, Suche)
  return <CleaningContent key={householdId} />;
}

function CleaningContent() {
  const { householdId, households, canWrite } = useData();
  const data = useTasks();
  useCategorySetup();
  const today = useToday();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const [query, setQuery] = useState(params.get('suche') ?? '');
  const [history, setHistory] = useState(false);
  const [doneLimit, setDoneLimit] = useState(DONE_PAGE);
  const [dutyOpen, setDutyOpen] = useState(false);
  const motion = useRef<ListMotion>(null);
  const start = (areaId: string): TaskInput => ({ ...EMPTY_TASK, due_on: today, recurrence: 'FREQ=WEEKLY', repeat_mode: 'after_done', category_id: areaId });
  const firstArea = data?.categories.find((c) => c.cleaning_area);
  // Ohne Bereich landete die Aufgabe in „Aufgaben“
  const startNew = () => (firstArea ? start(firstArea.id) : null);
  const editor = useTaskEditor(data, 'putzplan', motion, startNew);

  const wanted = params.get('ansicht');
  const view: View = wanted === 'bereiche' ? 'bereiche' : 'woche';
  const fadeRef = useFadeOnChange<HTMLDivElement>(view);
  const show = (name: View | 'verwalten', replace = true) => setParams({ ansicht: name }, { replace });
  const active = useMemo(() => new Set(editor.members.map((m) => m.id)), [editor.members]);

  if (!data) return <LoadingScreen label={t('module.cleaning')} />;

  if (wanted === 'verwalten' && canWrite) {
    return (
      <CategoryManager
        areas
        categories={data.categories}
        tasks={data.views}
        shared={editor.others}
        onBack={() => (hasListBelow() ? navigate(-1) : show('bereiche'))}
      />
    );
  }

  // Gesucht wird im ganzen Putzplan, unabhängig von der Ansicht
  const search = query.trim();
  const allDone = doneViews(data.views, data.completions, data.names, data.myMembershipId);
  const found = search ? searchTab(data.views, allDone, 'putzplan', search) : null;
  const plan = view === 'bereiche' || found !== null;
  const open = found ? found.open : inTab(data.open, 'putzplan');
  const areas = plan ? cleaningPlan(open, data.completions, data.categories, data.views).filter((a) => !found || a.tasks.length > 0) : [];
  const done = allDone.filter((d) => isCleaning(d.task));
  const week = cleaningWeek(open, today);
  const doneInWeek = done.filter((d) => doneDay(d) >= mondayOf(today));
  const doneToday = done.filter((d) => doneDay(d) === today);
  const doneList = history && plan && !found ? done.slice(0, doneLimit) : [];
  const doneDays = [...new Set(doneList.map(doneDay))];

  const items = (tasks: readonly TaskView[]) =>
    tasks.map((task) => (
      <TaskItem key={task.id} task={task} today={today} showAssignee={editor.others} readOnly={!canWrite} onComplete={editor.complete} onEdit={editor.edit} />
    ));

  const nextId = dutyOn(data.duty, addDays(today, 7), active);
  const next = editor.members.find((m) => m.id === nextId);
  // Allein gibt es nichts abzuwechseln
  const canSetDuty = canWrite && editor.members.length > 1;
  const dutyText = (
    <>
      <CalendarClock aria-hidden className="size-5 shrink-0 text-mod-cleaning" />
      <span className="min-w-0 flex-1">
        <span className="block font-semibold [overflow-wrap:anywhere]">{dutyLine(data.onDuty) ?? t('cleaning.duty.setUp')}</span>
        <span className="block text-sm text-muted-foreground [overflow-wrap:anywhere]">
          {data.onDuty ? (next ? t('cleaning.duty.next', { name: next.isMe ? t('tasks.youLower') : memberName(next) }) : null) : t('cleaning.duty.setUpHint')}
        </span>
      </span>
    </>
  );
  const dutyCard = 'flex min-h-14 w-full items-center gap-3 rounded-2xl border border-border bg-card px-4 py-2.5 text-left';

  return (
    <>
      <PageHeader
        title={t('module.cleaning')}
        actions={
          canWrite ? (
            <Button variant="ghost" className="text-muted-foreground" onClick={() => show('verwalten', false)}>
              <SlidersHorizontal />
              {t('cleaning.manage')}
            </Button>
          ) : undefined
        }
      />
      <div className="flex pc:max-w-3xl flex-col gap-4">
        {data.views.some(isCleaning) ? <SearchField accent="cleaning" label={t('cleaning.search')} value={query} onChange={setQuery} /> : null}
        {!canWrite ? <ReadOnlyNotice householdName={households.find((h) => h.id === householdId)?.name ?? ''} /> : null}
        {found ? null : <ViewSwitch views={VIEWS.map((name) => ({ name, label: t(`cleaning.view.${name}`) }))} active={view} onChange={show} />}

        <div ref={fadeRef}>
          <ListMotion ref={motion} scope={JSON.stringify([view, search])} className="flex flex-col gap-4">
            {plan ? (
              areas.length ? (
                <CleaningPlan
                  areas={areas}
                  today={today}
                  names={data.names}
                  myMembershipId={data.myMembershipId}
                  showAssignee={editor.others}
                  readOnly={!canWrite}
                  onComplete={editor.complete}
                  onEdit={editor.edit}
                  onNew={(area) => editor.openNew(start(area.id))}
                />
              ) : found?.done.length ? null : (
                <p role="status" className="rounded-xl bg-muted px-4 py-3 text-muted-foreground">
                  {search ? t('tasks.search.nothing', { query: search }) : t(canWrite ? 'tasks.plan.none' : 'guest.emptyText')}
                </p>
              )
            ) : (
              <>
                {canSetDuty ? (
                  <button type="button" onClick={() => setDutyOpen(true)} className={`${dutyCard} outline-none focus-visible:ring-3 focus-visible:ring-ring/50`}>
                    {dutyText}
                    <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                  </button>
                ) : data.onDuty ? (
                  <div className={dutyCard}>{dutyText}</div>
                ) : null}
                {week.overdue.length ? (
                  <Section title={t('tasks.group.overdue')} alert>
                    {items(week.overdue)}
                  </Section>
                ) : null}
                {week.rest.length ? <Section title={t('cleaning.week.rest')}>{items(week.rest)}</Section> : null}
                {!week.overdue.length && !week.rest.length ? (
                  <p role="status" className="rounded-xl bg-muted px-4 py-3 text-muted-foreground">
                    {t(open.length || done.length ? 'cleaning.week.none' : !canWrite ? 'guest.emptyText' : firstArea ? 'cleaning.first' : 'tasks.plan.none')}
                  </p>
                ) : null}
                {canWrite && firstArea ? (
                  <Button variant="outline" className="self-start" onClick={() => editor.openNew(start(firstArea.id))}>
                    <Plus />
                    {t('cleaning.new')}
                  </Button>
                ) : null}
                {doneInWeek.length ? (
                  <Section title={t('cleaning.week.done')}>
                    {doneInWeek.slice(0, DONE_PAGE).map((d) => (
                      <DoneItem key={d.completion.id} done={d} today={today} readOnly={!canWrite} onReopen={editor.reopen} />
                    ))}
                  </Section>
                ) : null}
              </>
            )}

            {found?.done.length ? (
              <Section title={t('tasks.search.done')}>
                {found.done.slice(0, DONE_PAGE).map((d) => (
                  <DoneItem key={d.completion.id} done={d} readOnly={!canWrite} onReopen={editor.reopen} />
                ))}
              </Section>
            ) : null}

            {plan && !found && !history && doneToday.length ? (
              <Section title={t('tasks.group.doneToday')}>
                {doneToday.map((d) => (
                  <DoneItem key={d.completion.id} done={d} readOnly={!canWrite} onReopen={editor.reopen} />
                ))}
              </Section>
            ) : null}
            {plan && !found && done.length > (history ? 0 : doneToday.length) ? (
              <Button
                variant="ghost"
                className="self-start text-muted-foreground"
                aria-expanded={history}
                onClick={() => {
                  editor.glide();
                  setHistory(!history);
                }}
              >
                {t(history ? 'tasks.plan.historyHide' : 'tasks.plan.history')}
              </Button>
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
            {doneList.length && done.length > doneLimit ? (
              <Button variant="outline" className="self-start" onClick={() => setDoneLimit((n) => n + DONE_PAGE)}>
                {t('tasks.done.older')}
              </Button>
            ) : null}
          </ListMotion>
        </div>
      </div>
      {editor.sheet}
      <DutySheet open={dutyOpen} duty={data.duty} members={editor.members} today={today} onClose={() => setDutyOpen(false)} />
    </>
  );
}
