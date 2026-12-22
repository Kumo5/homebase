import { useId, useState, type FormEvent } from 'react';
import { Trash2 } from 'lucide-react';
import { selectClass } from '@/shared/catalog/ItemFields';
import type { HouseholdMember } from '@/shared/household/households';
import { t } from '@/shared/i18n';
import { addDays, MAX_DAY, MIN_DAY } from '@/shared/lib/days';
import { cn } from '@/shared/lib/utils';
import { describeRecurrence, FREQUENCIES, WEEKDAYS, type Frequency, type Weekday } from '@/shared/recurrence/recurrence';
import { Button } from '@/shared/ui/button';
import { Checkbox } from '@/shared/ui/checkbox';
import { FormField } from '@/shared/ui/form-field';
import { Label } from '@/shared/ui/label';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/shared/ui/sheet';
import { formErrors, formFromTask, inputFromForm, ruleFromForm, withDate, withFrequency, type FormErrors } from '../data/form';
import type { TaskInput } from '../data/repository';
import { TASK_NOTES_MAX, TASK_TITLE_MAX } from '../data/tables';
import type { TaskView } from '../data/views';
import { tasksCheckbox } from './TaskItem';

export type SheetTarget = { task: TaskView | null; start: TaskInput };

const chip =
  'inline-flex h-11 min-w-11 items-center justify-center rounded-full border px-3 text-[15px] font-medium transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none';
const chipOn = 'border-primary bg-primary text-primary-foreground';
const chipOff = 'border-border bg-card hover:bg-muted';

/** Blatt von unten zum Anlegen und Bearbeiten. Wird je Aufgabe neu erzeugt (`key`), damit die Felder passen. */
export function TaskSheet({
  target,
  today,
  members,
  creatorName,
  shared,
  mayMakePrivate,
  onClose,
  onSave,
  onDelete,
}: {
  target: SheetTarget | null;
  today: string;
  /** wer zuständig sein kann (ohne Gäste) */
  members: readonly HouseholdMember[];
  creatorName: string | null;
  /** Gibt es in diesem Haushalt noch andere? Allein sind „Zuständig“ und „Nur für mich“ überflüssig. */
  shared: boolean;
  /** Gemeinsames privat stellen darf nur, wer es angelegt hat */
  mayMakePrivate: boolean;
  onClose: () => void;
  onSave: (input: TaskInput) => Promise<void>;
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
            today={today}
            members={members}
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
  today,
  members,
  creatorName,
  shared,
  mayMakePrivate,
  onSave,
  onDelete,
}: {
  target: SheetTarget;
  today: string;
  members: readonly HouseholdMember[];
  creatorName: string | null;
  shared: boolean;
  mayMakePrivate: boolean;
  onSave: (input: TaskInput) => Promise<void>;
  onDelete: (task: TaskView) => void;
}) {
  const id = useId();
  const { task, start } = target;
  const [form, setForm] = useState(() => formFromTask(start));
  const [errors, setErrors] = useState<FormErrors>({});
  const [busy, setBusy] = useState(false);
  const wasPrivate = start.visibility === 'private';
  const rule = ruleFromForm(form, start);

  const patch = (change: Partial<typeof form>) => {
    setForm((prev) => ({ ...prev, ...change }));
    setErrors({});
  };
  const setDate = (value: string) => {
    setForm((prev) => withDate(prev, value));
    setErrors({});
  };

  async function submit(event: FormEvent) {
    event.preventDefault();
    const found = formErrors(form);
    setErrors(found);
    if (Object.keys(found).length) return;
    setBusy(true);
    try {
      await onSave(inputFromForm(form, start));
    } finally {
      setBusy(false);
    }
  }

  const toggleDay = (day: Weekday) =>
    patch({ daysChosen: true, byDay: form.byDay.includes(day) ? (form.byDay.length > 1 ? form.byDay.filter((d) => d !== day) : form.byDay) : [...form.byDay, day] });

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
        <SheetTitle className="text-[19px] font-semibold [overflow-wrap:anywhere]">{task ? task.title : t('tasks.sheet.new')}</SheetTitle>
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

      <div className="flex flex-col gap-2">
        <div className="grid grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] gap-3">
          <div className="flex flex-col gap-2">
            <Label htmlFor={`${id}-due`} className="text-[15px]">
              {t('tasks.field.due')}
            </Label>
            <input
              id={`${id}-due`}
              type="date"
              value={form.dueOn}
              min={MIN_DAY}
              max={MAX_DAY}
              onChange={(e) => setDate(e.target.value)}
              aria-invalid={errors.dueOn ? true : undefined}
              aria-describedby={errors.dueOn ? `${id}-due-error` : undefined}
              className={cn(selectClass, 'min-w-0')}
            />
          </div>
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
        </div>
        {errors.dueOn ? (
          <p id={`${id}-due-error`} className="text-sm font-medium text-destructive">
            {t('tasks.field.dueInvalid')}
          </p>
        ) : null}
        <div className="flex flex-wrap gap-2">
          {[
            { value: today, label: t('day.today') },
            { value: addDays(today, 1), label: t('day.tomorrow') },
            ...(form.freq ? [] : [{ value: '', label: t('tasks.field.noDate') }]),
          ].map((option) => (
            <button
              key={option.label}
              type="button"
              aria-pressed={form.dueOn === option.value}
              onClick={() => setDate(option.value)}
              className={cn(chip, form.dueOn === option.value ? chipOn : chipOff)}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-col gap-3">
        <div className="flex flex-col gap-2">
          <Label htmlFor={`${id}-repeat`} className="text-[15px]">
            {t('tasks.field.repeat')}
          </Label>
          <select
            id={`${id}-repeat`}
            value={form.freq}
            onChange={(e) => {
              const freq = e.target.value as Frequency | '';
              setForm((prev) => withFrequency(prev, freq, today));
              setErrors({});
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
            {form.freq === 'WEEKLY' ? (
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
            {rule ? (
              <p role="status" className="text-sm text-muted-foreground">
                {describeRecurrence(rule)}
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
            value={form.assignedTo}
            onChange={(e) => patch({ assignedTo: e.target.value })}
            className={selectClass}
          >
            <option value="">{t('tasks.field.assigned.none')}</option>
            {members.map((m) => (
              <option key={m.id} value={m.id}>
                {m.isMe ? t('members.youSuffix', { name: m.name ?? t('members.unnamed') }) : (m.name ?? t('members.unnamed'))}
              </option>
            ))}
          </select>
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
