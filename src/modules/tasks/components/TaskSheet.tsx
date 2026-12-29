import { useId, useState, type FormEvent } from 'react';
import { ChevronDown, Trash2 } from 'lucide-react';
import { selectClass } from '@/shared/catalog/ItemFields';
import type { HouseholdMember } from '@/shared/household/households';
import { LOCALE, t } from '@/shared/i18n';
import { useUnsaved } from '@/shared/lib/unsaved';
import { addDays, dayLabel, isDay, MAX_DAY, MIN_DAY } from '@/shared/lib/days';
import { cn } from '@/shared/lib/utils';
import { FREQUENCIES, WEEKDAYS, type Frequency, type Weekday } from '@/shared/recurrence/recurrence';
import { Button } from '@/shared/ui/button';
import { Checkbox } from '@/shared/ui/checkbox';
import { FormField } from '@/shared/ui/form-field';
import { Label } from '@/shared/ui/label';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/shared/ui/sheet';
import {
  formErrors,
  formFromTask,
  inputFromForm,
  hasMore,
  isRotating,
  longestMonth,
  ruleFromForm,
  withCategory,
  withDate,
  withFrequency,
  withRhythm,
  type FormErrors,
  type TaskForm,
} from '../data/form';
import type { TaskInput } from '../data/repository';
import { TASK_NOTES_MAX, TASK_TITLE_MAX, type CategoryRow } from '../data/tables';
import type { TaskView } from '../data/views';
import { CategorySelect } from './CategorySelect';
import { describeRepeat, tasksCheckbox } from './TaskItem';

export type SheetTarget = { task: TaskView | null; start: TaskInput };

const chip =
  'inline-flex h-11 min-w-11 items-center justify-center rounded-full border px-3 text-[15px] font-medium transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none';
const chipOn = 'border-primary bg-primary text-primary-foreground';
const chipOff = 'border-border bg-card hover:bg-muted';

/** Wert von „Reihum“ in der Auswahl „Zuständig“ */
const ROTATE = 'reihum';
const monthName = new Intl.DateTimeFormat(LOCALE, { month: 'long' });

const memberName = (m: HouseholdMember) =>
  m.isMe ? t('members.youSuffix', { name: m.name ?? t('members.unnamed') }) : (m.name ?? t('members.unnamed'));

/** Runde so drehen, dass `first` vorn steht */
function startingWith(ids: string[], first: string): string[] {
  const at = ids.indexOf(first);
  return at > 0 ? [...ids.slice(at), ...ids.slice(0, at)] : ids;
}

/** Blatt von unten zum Anlegen und Bearbeiten. Wird je Aufgabe neu erzeugt (`key`), damit die Felder passen. */
export function TaskSheet({
  target,
  cleaning,
  dutyOn,
  today,
  earliest,
  members,
  categories,
  creatorName,
  shared,
  mayMakePrivate,
  onClose,
  onSave,
  onDelete,
}: {
  target: SheetTarget | null;
  /** Blatt im Putzplan: „Bereich“ gleich oben statt „Kategorie“ unter „Mehr“ */
  cleaning: boolean;
  /** Wochendienst an: Er übernimmt Putzaufgaben, bei denen niemand eingetragen ist */
  dutyOn: boolean;
  today: string;
  /** frühester errechneter Termin (nach dem zuletzt abgehakten) */
  earliest: string;
  /** wer zuständig sein kann (ohne Gäste) */
  members: readonly HouseholdMember[];
  categories: readonly CategoryRow[];
  creatorName: string | null;
  /** Gibt es in diesem Haushalt noch andere? Allein sind „Zuständig“ und „Nur für mich“ überflüssig. */
  shared: boolean;
  /** Gemeinsames privat stellen darf nur, wer es angelegt hat */
  mayMakePrivate: boolean;
  onClose: () => void;
  /** `base`: Stand beim Öffnen, in derselben Schreibweise wie `input` */
  onSave: (input: TaskInput, base: TaskInput, autoDate: boolean) => Promise<void>;
  onDelete: (task: TaskView) => void;
}) {
  return (
    <Sheet open={target !== null} onOpenChange={(open) => !open && onClose()}>
      <SheetContent
        side="bottom"
        // Beim Bearbeiten nicht gleich ins Titelfeld springen: sonst verdeckt auf dem Handy die Tastatur das Blatt
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          (event.currentTarget as HTMLElement | null)?.focus();
        }}
        className="mx-auto max-h-[92dvh] w-full max-w-lg overflow-y-auto sm:rounded-b-none"
      >
        {target ? (
          <TaskFormFields
            key={target.task?.id ?? 'new'}
            target={target}
            cleaning={cleaning}
            dutyOn={dutyOn}
            today={today}
            earliest={earliest}
            members={members}
            categories={categories}
            creatorName={creatorName}
            shared={shared}
            mayMakePrivate={mayMakePrivate}
            onSave={onSave}
            onDelete={onDelete}
          />
        ) : null}
      </SheetContent>
    </Sheet>
  );
}

function TaskFormFields({
  target,
  cleaning,
  dutyOn,
  today,
  earliest,
  members,
  categories,
  creatorName,
  shared,
  mayMakePrivate,
  onSave,
  onDelete,
}: {
  target: SheetTarget;
  cleaning: boolean;
  dutyOn: boolean;
  today: string;
  /** frühester errechneter Termin (nach dem zuletzt abgehakten) */
  earliest: string;
  members: readonly HouseholdMember[];
  categories: readonly CategoryRow[];
  creatorName: string | null;
  shared: boolean;
  mayMakePrivate: boolean;
  /** `base`: Stand beim Öffnen, in derselben Schreibweise wie `input` */
  onSave: (input: TaskInput, base: TaskInput, autoDate: boolean) => Promise<void>;
  onDelete: (task: TaskView) => void;
}) {
  const id = useId();
  const { task, start } = target;
  const [form, setForm] = useState(() => formFromTask(start, !task));
  const [dateOpen, setDateOpen] = useState(false);
  const [more, setMore] = useState(() => hasMore(formFromTask(start), cleaning));
  const [errors, setErrors] = useState<FormErrors>({});
  const [busy, setBusy] = useState(false);
  // Verglichen wird, was gespeichert würde, dazu das noch Unfertige der Wiederholung
  useUnsaved({ ...inputFromForm(form), freq: form.freq, interval: form.interval, until: form.until }, !task && Boolean(start.title.trim()));
  const wasPrivate = start.visibility === 'private';
  const rule = ruleFromForm(form);
  const rotating = isRotating(form);
  const inCleaningPlan = categories.some((c) => c.id === form.categoryId && c.cleaning_area);

  const change = (update: (prev: TaskForm) => TaskForm) => {
    setForm(update);
    setErrors({});
  };
  const patch = (values: Partial<TaskForm>) => change((prev) => ({ ...prev, ...values }));

  async function submit(event: FormEvent) {
    event.preventDefault();
    const found = formErrors(form);
    setErrors(found);
    // Ein Fehler darin darf nicht zugeklappt sein
    if (found.interval || found.until) setMore(true);
    if (Object.keys(found).length) return;
    setBusy(true);
    try {
      await onSave(inputFromForm(form), inputFromForm(formFromTask(start)), form.dateAuto);
    } finally {
      setBusy(false);
    }
  }

  const toggleDay = (day: Weekday) => {
    const byDay = form.byDay.includes(day) ? form.byDay.filter((d) => d !== day) : [...form.byDay, day];
    if (byDay.length) change((prev) => withRhythm(prev, { byDay, daysChosen: true }, earliest));
  };

  const dateInput = (
    <div className="flex flex-col gap-2">
      <Label htmlFor={`${id}-due`} className="text-[15px]">
        {t(form.freq ? 'tasks.field.date' : 'tasks.field.due')}
      </Label>
      <input
        id={`${id}-due`}
        type="date"
        value={form.dueOn}
        min={MIN_DAY}
        max={MAX_DAY}
        onChange={(e) => change((prev) => withDate(prev, e.target.value))}
        aria-invalid={errors.dueOn ? true : undefined}
        aria-describedby={errors.dueOn ? `${id}-due-error` : undefined}
        className={cn(selectClass, 'min-w-0')}
      />
      {errors.dueOn ? (
        <p id={`${id}-due-error`} className="text-sm font-medium text-destructive">
          {t('tasks.field.dueInvalid')}
        </p>
      ) : null}
    </div>
  );
  const timeInput = (
    <div className="flex flex-col gap-2">
      <Label htmlFor={`${id}-time`} className="text-[15px]">
        {t('tasks.field.time')}
      </Label>
      <input
        id={`${id}-time`}
        type="time"
        value={form.dueOn ? form.dueTime : ''}
        disabled={!form.dueOn}
        onChange={(e) => patch({ dueTime: e.target.value })}
        className={cn(selectClass, 'min-w-0 disabled:opacity-50')}
      />
    </div>
  );

  const categoryInput = categories.length ? (
    <div className="flex flex-col gap-2">
      <Label id={`${id}-category-label`} htmlFor={`${id}-category`} className="text-[15px]">
        {t(cleaning ? 'tasks.field.area' : 'tasks.field.category')}
      </Label>
      <CategorySelect
        id={`${id}-category`}
        labelId={`${id}-category-label`}
        categories={categories}
        value={form.categoryId}
        onChange={(chosen) => change((prev) => withCategory(prev, chosen?.id ?? '', Boolean(chosen?.cleaning_area), earliest))}
      />
    </div>
  ) : null;

  const privacyHint = !task
    ? t('tasks.field.privateHint')
    : form.onlyMe && !wasPrivate
      ? task.recurrence
        ? `${t('tasks.field.privateMove')} ${t('tasks.field.privateMoveHistory')}`
        : t('tasks.field.privateMove')
      : !form.onlyMe && wasPrivate
        ? t('tasks.field.shareMove')
        : t('tasks.field.privateHint');

  return (
    <form noValidate onSubmit={(e) => void submit(e)} className="flex flex-col gap-5 px-4 pb-4">
      <SheetHeader className="px-0 pr-12 pb-0">
        <SheetTitle className="text-[19px] font-semibold [overflow-wrap:anywhere]">{task ? task.title : t(cleaning ? 'cleaning.new' : 'tasks.sheet.new')}</SheetTitle>
        <SheetDescription>
          {!task ? t('tasks.sheet.hintNew') : creatorName ? t('tasks.sheet.hintEdit', { name: creatorName }) : t('tasks.sheet.edit')}
        </SheetDescription>
      </SheetHeader>

      <FormField
        id={`${id}-title`}
        label={t('tasks.field.title')}
        value={form.title}
        maxLength={TASK_TITLE_MAX}
        autoComplete="off"
        error={errors.title ? t('validation.required') : undefined}
        onChange={(e) => patch({ title: e.target.value })}
      />

      {cleaning ? categoryInput : null}

      {form.freq ? (
        <div className="flex flex-col gap-2">
          <div className="flex min-h-11 flex-wrap items-center gap-x-2 rounded-xl bg-muted py-1 pr-1 pl-4">
            <p className="flex-1 basis-40" role="status">
              {t(task?.recurrence ? 'tasks.field.nextDate' : 'tasks.field.firstDate')}{' '}
              <span className="font-semibold">{isDay(form.dueOn) ? dayLabel(form.dueOn, today) : t('tasks.field.dateMissing')}</span>
            </p>
            {!dateOpen && !errors.dueOn ? (
              <Button type="button" variant="ghost" onClick={() => setDateOpen(true)} aria-label={t('tasks.field.changeDateLabel')}>
                {t('tasks.field.changeDate')}
              </Button>
            ) : null}
          </div>
          {dateOpen || errors.dueOn ? dateInput : null}
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          {dateInput}
          <div className="flex flex-wrap gap-2">
            {[
              { value: today, label: t('day.today') },
              { value: addDays(today, 1), label: t('day.tomorrow') },
              { value: '', label: t('tasks.field.noDate') },
            ].map((option) => (
              <button
                key={option.label}
                type="button"
                aria-pressed={form.dueOn === option.value}
                onClick={() => change((prev) => withDate(prev, option.value))}
                className={cn(chip, form.dueOn === option.value ? chipOn : chipOff)}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-2">
          <Label htmlFor={`${id}-repeat`} className="text-[15px]">
            {t('tasks.field.repeat')}
          </Label>
          <select
            id={`${id}-repeat`}
            value={form.freq}
            onChange={(e) => {
              const freq = e.target.value as Frequency | '';
              change((prev) => withFrequency(prev, freq, earliest, inCleaningPlan));
            }}
            className={selectClass}
          >
            <option value="">{t('tasks.field.repeat.none')}</option>
            {FREQUENCIES.map((f) => (
              <option key={f} value={f}>
                {t(`tasks.field.repeat.${f}`)}
              </option>
            ))}
          </select>
        </div>

        {form.freq ? (
          <>
            {form.freq === 'WEEKLY' && !form.afterDone ? (
              <fieldset>
                <legend className="pb-2 text-[15px] font-medium">{t('tasks.field.weekdays')}</legend>
                <div className="grid grid-cols-7 gap-1">
                  {WEEKDAYS.map((day) => (
                    <button
                      key={day}
                      type="button"
                      aria-pressed={form.byDay.includes(day)}
                      aria-label={t(`weekday.long.${day}`)}
                      onClick={() => toggleDay(day)}
                      className={cn(chip, 'min-w-0 rounded-lg px-0', form.byDay.includes(day) ? chipOn : chipOff)}
                    >
                      {t(`weekday.short.${day}`)}
                    </button>
                  ))}
                </div>
              </fieldset>
            ) : null}

            {(form.freq === 'MONTHLY' || form.freq === 'YEARLY') && !form.afterDone ? (
              <div className="flex flex-col gap-2">
                <div className={cn('grid gap-3', form.freq === 'YEARLY' && 'grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)]')}>
                  <div className="flex flex-col gap-2">
                    <Label htmlFor={`${id}-monthday`} className="text-[15px]">
                      {t(form.freq === 'MONTHLY' ? 'tasks.field.monthDay' : 'tasks.field.yearDay')}
                    </Label>
                    <select
                      id={`${id}-monthday`}
                      value={form.monthDay}
                      onChange={(e) => {
                        const monthDay = Number(e.target.value);
                        change((prev) => withRhythm(prev, { monthDay }, earliest));
                      }}
                      className={selectClass}
                    >
                      {Array.from({ length: form.freq === 'YEARLY' ? longestMonth(form.month) : 31 }, (_, i) => (
                        <option key={i} value={i + 1}>
                          {t('tasks.field.dayNumber', { day: i + 1 })}
                        </option>
                      ))}
                    </select>
                  </div>
                  {form.freq === 'YEARLY' ? (
                    <div className="flex flex-col gap-2">
                      <Label htmlFor={`${id}-month`} className="text-[15px]">
                        {t('tasks.field.month')}
                      </Label>
                      <select
                        id={`${id}-month`}
                        value={form.month}
                        onChange={(e) => {
                          const month = Number(e.target.value);
                          change((prev) => withRhythm(prev, { month }, earliest));
                        }}
                        className={selectClass}
                      >
                        {Array.from({ length: 12 }, (_, i) => (
                          <option key={i} value={i + 1}>
                            {monthName.format(new Date(2024, i, 1))}
                          </option>
                        ))}
                      </select>
                    </div>
                  ) : null}
                </div>
                {form.freq === 'MONTHLY' && form.monthDay > 28 ? (
                  <p className="text-sm text-muted-foreground">{t('tasks.field.monthDayHint')}</p>
                ) : null}
              </div>
            ) : null}
            {rule ? (
              <p role="status" className="text-sm text-muted-foreground">
                {describeRepeat(rule, form.afterDone)}
              </p>
            ) : null}
          </>
        ) : null}
      </div>

      {shared && !form.onlyMe ? (
        <div className="flex flex-col gap-2">
          <Label htmlFor={`${id}-assigned`} className="text-[15px]">
            {t('tasks.field.assigned')}
          </Label>
          <select
            id={`${id}-assigned`}
            value={rotating ? ROTATE : form.assignedTo}
            onChange={(e) => {
              const value = e.target.value;
              if (value !== ROTATE) return patch({ assignedTo: value, rotating: false });
              // Vorschlag: alle, und wer bisher zuständig war, ist zuerst dran
              const all = members.map((m) => m.id);
              patch({ rotating: true, rotation: form.rotation.length > 1 ? form.rotation : startingWith(all, form.assignedTo) });
            }}
            className={selectClass}
          >
            <option value="">{t(dutyOn && inCleaningPlan ? 'tasks.field.assigned.duty' : 'tasks.field.assigned.none')}</option>
            {members.map((m) => (
              <option key={m.id} value={m.id}>
                {memberName(m)}
              </option>
            ))}
            {form.freq && members.length > 1 ? <option value={ROTATE}>{t('tasks.field.rotation')}</option> : null}
          </select>
          {rotating ? (
            <RotationFields
              id={id}
              members={members}
              rotation={form.rotation}
              onDuty={form.assignedTo}
              personLabel={t(task?.rotation ? 'tasks.field.rotationNow' : 'tasks.field.rotationFirst')}
              invalid={Boolean(errors.rotation)}
              onChange={(rotation, assignedTo) => patch({ rotation, assignedTo })}
            />
          ) : null}
        </div>
      ) : null}

      {wasPrivate || (shared && (!task || mayMakePrivate)) ? (
        <div>
          <label className="flex min-h-11 cursor-pointer items-center gap-3">
            <Checkbox
              checked={form.onlyMe}
              onCheckedChange={(v) => patch({ onlyMe: v === true })}
              aria-describedby={`${id}-private-hint`}
              className={tasksCheckbox}
            />
            <span>{t('tasks.field.private')}</span>
          </label>
          <p id={`${id}-private-hint`} className="pl-9 text-sm text-muted-foreground">
            {privacyHint}
          </p>
        </div>
      ) : null}

      <div className="flex flex-col gap-5">
        <Button
          type="button"
          variant="ghost"
          aria-expanded={more}
          aria-controls={`${id}-more`}
          disabled={Boolean(errors.interval || errors.until)}
          onClick={() => setMore(!more)}
          className="h-auto min-h-11 justify-between px-3 text-left whitespace-normal"
        >
          {t(cleaning ? 'tasks.more.cleaning' : form.freq ? 'tasks.more.repeat' : 'tasks.more')}
          <ChevronDown aria-hidden className={cn('transition-transform motion-reduce:transition-none', more && 'rotate-180')} />
        </Button>
        {more ? (
          <div id={`${id}-more`} className="flex flex-col gap-5">
            {form.freq ? (
              <>
                <fieldset>
                  <legend className="pb-2 text-[15px] font-medium">{t('tasks.field.mode')}</legend>
                  <div className="grid grid-cols-2 gap-1 rounded-xl bg-muted p-1">
                    {[false, true].map((afterDone) => (
                      <button
                        key={String(afterDone)}
                        type="button"
                        aria-pressed={form.afterDone === afterDone}
                        onClick={() => change((prev) => withRhythm(prev, { afterDone, modeChosen: true }, earliest))}
                        className={cn(
                          'min-h-11 rounded-lg px-2 text-[15px] font-medium transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none',
                          form.afterDone === afterDone ? 'bg-primary font-semibold text-primary-foreground' : 'text-muted-foreground hover:text-foreground',
                        )}
                      >
                        {t(afterDone ? 'tasks.field.mode.afterDone' : 'tasks.field.mode.fixed')}
                      </button>
                    ))}
                  </div>
                  <p className="pt-2 text-sm text-muted-foreground">
                    {t(form.afterDone ? 'tasks.field.mode.afterDoneHint' : 'tasks.field.mode.fixedHint')}
                  </p>
                </fieldset>
                <div className="grid grid-cols-2 items-end gap-3">
                  <FormField
                    id={`${id}-interval`}
                    label={t(`tasks.field.interval.${form.freq}`)}
                    inputMode="numeric"
                    value={form.interval}
                    autoComplete="off"
                    maxLength={3}
                    error={errors.interval ? t('tasks.field.intervalInvalid') : undefined}
                    onChange={(e) => patch({ interval: e.target.value })}
                  />
                  <FormField
                    id={`${id}-until`}
                    label={t('tasks.field.until')}
                    type="date"
                    value={form.until}
                    min={form.dueOn || MIN_DAY}
                    max={MAX_DAY}
                    error={errors.until ? t('tasks.field.untilInvalid') : undefined}
                    onChange={(e) => patch({ until: e.target.value })}
                  />
                </div>
              </>
            ) : null}
            {timeInput}
            <div className="flex flex-col gap-2">
              <Label htmlFor={`${id}-notes`} className="text-[15px]">
                {t('tasks.field.notes')}
              </Label>
              <textarea
                id={`${id}-notes`}
                value={form.notes}
                rows={3}
                maxLength={TASK_NOTES_MAX}
                onChange={(e) => patch({ notes: e.target.value })}
                className={cn(selectClass, 'h-auto min-h-22 resize-y py-2.5')}
              />
            </div>
            {cleaning ? null : categoryInput}
          </div>
        ) : null}
      </div>

      <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-between">
        {task ? (
          <Button type="button" variant="ghost" className="text-destructive" onClick={() => onDelete(task)}>
            <Trash2 />
            {t('tasks.delete')}
          </Button>
        ) : null}
        <Button type="submit" disabled={busy} className="sm:ml-auto">
          {task ? t('tasks.save') : t('tasks.create')}
        </Button>
      </div>
    </form>
  );
}

/** Reihum: Personen in der Reihenfolge antippen, in der sie dran sind; darunter, wer gerade dran ist */
export function RotationFields({
  id,
  members,
  rotation,
  onDuty,
  personLabel,
  invalid,
  onChange,
}: {
  id: string;
  members: readonly HouseholdMember[];
  rotation: readonly string[];
  onDuty: string;
  personLabel: string;
  invalid: boolean;
  onChange: (rotation: string[], onDuty: string) => void;
}) {
  const person = rotation.includes(onDuty) ? onDuty : (rotation[0] ?? '');
  const chosen = rotation.map((r) => members.find((m) => m.id === r)).filter((m) => m !== undefined);
  return (
    <fieldset className="flex flex-col gap-2 pt-2" aria-describedby={`${id}-rotation-hint`}>
      <legend className="pb-2 text-[15px] font-medium">{t('tasks.field.rotationOrder')}</legend>
      <div className="flex flex-wrap gap-2">
        {members.map((m) => {
          const place = rotation.indexOf(m.id);
          return (
            <button
              key={m.id}
              type="button"
              aria-pressed={place >= 0}
              onClick={() => onChange(place >= 0 ? rotation.filter((r) => r !== m.id) : [...rotation, m.id], onDuty)}
              className={cn(chip, 'h-auto min-h-11 max-w-full px-4 py-2 [overflow-wrap:anywhere]', place >= 0 ? chipOn : chipOff)}
            >
              {place >= 0 ? `${place + 1}. ${memberName(m)}` : memberName(m)}
            </button>
          );
        })}
      </div>
      <p id={`${id}-rotation-hint`} className={cn('text-sm', invalid ? 'font-medium text-destructive' : 'text-muted-foreground')}>
        {t(invalid ? 'tasks.field.rotationTooFew' : 'tasks.field.rotationHint')}
      </p>
      {chosen.length > 1 ? (
        <div className="flex flex-col gap-2 pt-1">
          <Label htmlFor={`${id}-duty`} className="text-[15px]">
            {personLabel}
          </Label>
          <select id={`${id}-duty`} value={person} onChange={(e) => onChange([...rotation], e.target.value)} className={selectClass}>
            {chosen.map((m) => (
              <option key={m.id} value={m.id}>
                {memberName(m)}
              </option>
            ))}
          </select>
        </div>
      ) : null}
    </fieldset>
  );
}
