import { useId, useState, type FormEvent } from 'react';
import { selectClass } from '@/shared/catalog/ItemFields';
import type { HouseholdMember } from '@/shared/household/households';
import { t } from '@/shared/i18n';
import { useUnsaved } from '@/shared/lib/unsaved';
import { MAX_DAY } from '@/shared/lib/days';
import { cn } from '@/shared/lib/utils';
import { describeRecurrence, FREQUENCIES, WEEKDAYS, type Frequency } from '@/shared/recurrence/recurrence';
import { Button } from '@/shared/ui/button';
import { Checkbox } from '@/shared/ui/checkbox';
import { ColorPicker } from '@/shared/ui/color-picker';
import { ConfirmDialog } from '@/shared/ui/confirm-dialog';
import { FormField } from '@/shared/ui/form-field';
import { Label } from '@/shared/ui/label';
import { SheetDescription, SheetHeader, SheetTitle } from '@/shared/ui/sheet';
import { Switch } from '@/shared/ui/switch';
import {
  formErrors,
  formFromInput,
  inputFromForm,
  ruleFromForm,
  toggleWeekday,
  withAllDay,
  withFrequency,
  withStart,
  withStartTime,
  type EventForm as Form,
  type FormErrors,
} from '../data/form';
import { REMINDERS, shownReminder, type Reminder } from '../data/reminder';
import { rhythmOf, type EventInput } from '../data/repository';
import { EVENT_LOCATION_MAX, EVENT_NOTES_MAX, EVENT_TITLE_MAX, MIN_EVENT_DAY } from '../data/tables';
import { fullDay, memberName, reminderText } from './describe';

const chip =
  'inline-flex min-h-11 min-w-11 items-center justify-center rounded-full border px-4 py-2 text-[15px] font-medium transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none';
const chipOn = 'border-primary bg-primary text-primary-foreground';
const chipOff = 'border-border bg-card hover:bg-muted';

const ErrorText = ({ id, children }: { id: string; children: string }) => (
  <p id={id} className="text-sm font-medium text-destructive">
    {children}
  </p>
);

/** Felder zum Anlegen und Bearbeiten. Wird je Termin neu erzeugt (`key`), damit die Felder passen. */
export function EventForm({
  start,
  mode,
  members,
  shared,
  mayMakePrivate,
  resetsDays,
  onSave,
}: {
  start: EventInput;
  /** neu, einmaliger Termin, alle einer Serie, nur ein Tag einer Serie */
  mode: 'new' | 'single' | 'all' | 'one';
  /** alle im Haushalt; allein gibt es weder „Dabei“ noch „Nur für mich“ */
  members: readonly HouseholdMember[];
  shared: boolean;
  /** Gemeinsames privat stellen darf nur, wer es angelegt hat */
  mayMakePrivate: boolean;
  /** Ein neuer Rhythmus würde einzeln geänderte Tage zurücksetzen: vorher fragen */
  resetsDays: boolean;
  /** `base`: Stand beim Öffnen, in derselben Schreibweise wie `input` */
  onSave: (input: EventInput, base: EventInput) => Promise<void>;
}) {
  const id = useId();
  const [form, setForm] = useState(() => formFromInput(start));
  const [errors, setErrors] = useState<FormErrors>({});
  const [busy, setBusy] = useState(false);
  // Verglichen wird, was gespeichert würde, dazu das noch Unfertige der Wiederholung
  useUnsaved({ ...inputFromForm(form), participants: [...form.participants].sort(), freq: form.freq, interval: form.interval, until: form.until });
  const [confirming, setConfirming] = useState<'reset' | 'single' | null>(null);
  const wasPrivate = start.visibility === 'private';
  const onlyDay = mode === 'one';
  const rule = ruleFromForm(form);

  const change = (update: (prev: Form) => Form) => {
    setForm(update);
    setErrors({});
  };
  const patch = (values: Partial<Form>) => change((prev) => ({ ...prev, ...values }));

  const base = () => inputFromForm(formFromInput(start));

  async function save() {
    setBusy(true);
    try {
      await onSave(inputFromForm(form), base());
    } finally {
      setBusy(false);
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    const found = formErrors(form);
    setErrors(found);
    if (Object.keys(found).length) return;
    if (mode === 'all' && !form.freq) setConfirming('single');
    else if (mode === 'all' && resetsDays && rhythmOf(inputFromForm(form)) !== rhythmOf(base())) setConfirming('reset');
    else void save();
  }

  const startError = errors.startsOn ? 'calendar.field.startInvalid' : errors.startTime ? 'calendar.field.timeMissing' : null;
  const endError = errors.end ? 'calendar.field.endInvalid' : errors.tooLong ? 'calendar.field.tooLong' : null;
  const privacyHint =
    mode !== 'new' && form.onlyMe && !wasPrivate
      ? 'calendar.field.privateMove'
      : !form.onlyMe && wasPrivate
        ? 'calendar.field.shareMove'
        : 'calendar.field.privateHint';
  const dateRow = cn('grid gap-3', !form.allDay && 'grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]');

  return (
    <form noValidate onSubmit={submit} className="flex flex-col gap-5 px-4 pb-4">
      <SheetHeader className="px-0 pr-12 pb-0">
        <SheetTitle className="text-[19px] font-semibold [overflow-wrap:anywhere]">
          {t(mode === 'new' ? 'calendar.new' : 'calendar.sheet.edit')}
        </SheetTitle>
        <SheetDescription className={mode === 'single' ? 'sr-only' : undefined}>
          {t(mode === 'new' ? 'calendar.sheet.hintNew' : onlyDay ? 'calendar.sheet.editOne' : mode === 'all' ? 'calendar.sheet.editAll' : 'calendar.sheet.edit')}
        </SheetDescription>
      </SheetHeader>

      <FormField
        id={`${id}-title`}
        label={t('calendar.field.title')}
        value={form.title}
        maxLength={EVENT_TITLE_MAX}
        autoComplete="off"
        error={errors.title ? t('validation.required') : undefined}
        onChange={(e) => patch({ title: e.target.value })}
      />

      <div className="flex flex-col gap-3">
        <div className="flex min-h-11 items-center justify-between gap-3">
          <Label htmlFor={`${id}-allday`} className="flex-1 py-2 text-[15px]">
            {t('calendar.allDay')}
          </Label>
          <Switch id={`${id}-allday`} checked={form.allDay} onCheckedChange={(on) => change((prev) => withAllDay(prev, on))} />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor={`${id}-start`} className="text-[15px]">
            {t(mode === 'all' ? 'calendar.field.startSeries' : 'calendar.field.start')}
          </Label>
          <div className={dateRow}>
            <input
              id={`${id}-start`}
              type="date"
              value={form.startsOn}
              min={MIN_EVENT_DAY}
              max={MAX_DAY}
              onChange={(e) => change((prev) => withStart(prev, e.target.value))}
              aria-invalid={errors.startsOn ? true : undefined}
              aria-describedby={startError ? `${id}-start-error` : undefined}
              className={cn(selectClass, 'min-w-0')}
            />
            {form.allDay ? null : (
              <input
                type="time"
                value={form.startTime}
                onChange={(e) => change((prev) => withStartTime(prev, e.target.value))}
                aria-label={t('calendar.field.startTime')}
                aria-invalid={errors.startTime ? true : undefined}
                aria-describedby={startError ? `${id}-start-error` : undefined}
                className={cn(selectClass, 'min-w-0')}
              />
            )}
          </div>
          {startError ? <ErrorText id={`${id}-start-error`}>{t(startError)}</ErrorText> : null}
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor={`${id}-end`} className="text-[15px]">
            {t('calendar.field.end')}
          </Label>
          <div className={dateRow}>
            <input
              id={`${id}-end`}
              type="date"
              value={form.endsOn}
              min={form.startsOn || MIN_EVENT_DAY}
              max={MAX_DAY}
              onChange={(e) => patch({ endsOn: e.target.value })}
              aria-invalid={endError ? true : undefined}
              aria-describedby={endError ? `${id}-end-error` : undefined}
              className={cn(selectClass, 'min-w-0')}
            />
            {form.allDay ? null : (
              <input
                type="time"
                value={form.endTime}
                onChange={(e) => patch({ endTime: e.target.value })}
                aria-label={t('calendar.field.endTime')}
                aria-invalid={errors.end ? true : undefined}
                aria-describedby={endError ? `${id}-end-error` : undefined}
                className={cn(selectClass, 'min-w-0')}
              />
            )}
          </div>
          {endError ? <ErrorText id={`${id}-end-error`}>{t(endError)}</ErrorText> : null}
        </div>
      </div>

      {onlyDay ? null : (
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
                change((prev) => withFrequency(prev, freq));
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
                    onClick={() => change((prev) => toggleWeekday(prev, day))}
                    className={cn(chip, 'min-w-0 rounded-lg px-0', form.byDay.includes(day) ? chipOn : chipOff)}
                  >
                    {t(`weekday.short.${day}`)}
                  </button>
                ))}
              </div>
            </fieldset>
          ) : null}
          {form.freq ? (
            <>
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
                  min={form.startsOn || MIN_EVENT_DAY}
                  max={MAX_DAY}
                  error={errors.until ? t('calendar.field.untilInvalid') : undefined}
                  onChange={(e) => patch({ until: e.target.value })}
                />
              </div>
              {rule ? (
                <p role="status" className="text-sm text-muted-foreground">
                  {describeRecurrence(rule)}
                  {form.freq === 'MONTHLY' && form.monthDay > 28 ? `. ${t('tasks.field.monthDayHint')}` : null}
                  {form.freq === 'YEARLY' && form.startsOn.endsWith('-02-29') ? `. ${t('calendar.field.leapDay')}` : null}
                </p>
              ) : null}
            </>
          ) : null}
          <div className="flex flex-col gap-2">
            <Label htmlFor={`${id}-reminder`} className="text-[15px]">
              {t('calendar.field.reminder')}
            </Label>
            <select
              id={`${id}-reminder`}
              value={form.reminder === null ? '' : shownReminder(form.reminder, form.allDay)}
              onChange={(e) => patch({ reminder: e.target.value ? (Number(e.target.value) as Reminder) : null })}
              aria-describedby={`${id}-reminder-hint`}
              className={selectClass}
            >
              <option value="">{t('calendar.reminder.none')}</option>
              {(form.allDay ? ([0, 1440] as const) : REMINDERS).map((minutes) => (
                <option key={minutes} value={minutes}>
                  {reminderText(minutes, form.allDay)}
                </option>
              ))}
            </select>
            <p id={`${id}-reminder-hint`} className="text-sm text-muted-foreground">
              {t(shared && !form.onlyMe ? 'calendar.field.reminderHint' : 'calendar.field.reminderHintMe')}
            </p>
          </div>
        </div>
      )}

      <FormField
        id={`${id}-location`}
        label={t('calendar.field.location')}
        value={form.location}
        maxLength={EVENT_LOCATION_MAX}
        autoComplete="off"
        onChange={(e) => patch({ location: e.target.value })}
      />

      <div className="flex flex-col gap-2">
        <Label htmlFor={`${id}-notes`} className="text-[15px]">
          {t('calendar.field.notes')}
        </Label>
        <textarea
          id={`${id}-notes`}
          value={form.notes}
          rows={3}
          maxLength={EVENT_NOTES_MAX}
          onChange={(e) => patch({ notes: e.target.value })}
          className={cn(selectClass, 'h-auto min-h-22 resize-y py-2.5')}
        />
      </div>

      <ColorPicker label={t('calendar.field.color')} value={form.color} onChange={(color) => patch({ color })} />

      {shared && !form.onlyMe ? (
        <fieldset aria-describedby={`${id}-with-hint`}>
          <legend className="pb-2 text-[15px] font-medium">{t('calendar.field.participants')}</legend>
          <div className="flex flex-wrap gap-2">
            {members.map((m) => {
              const on = form.participants.includes(m.id);
              return (
                <button
                  key={m.id}
                  type="button"
                  aria-pressed={on}
                  onClick={() =>
                    change((prev) => ({
                      ...prev,
                      participants: prev.participants.includes(m.id)
                        ? prev.participants.filter((p) => p !== m.id)
                        : [...prev.participants, m.id],
                    }))
                  }
                  className={cn(chip, 'max-w-full [overflow-wrap:anywhere]', on ? chipOn : chipOff)}
                >
                  {memberName(m)}
                </button>
              );
            })}
          </div>
          <p id={`${id}-with-hint`} className="pt-2 text-sm text-muted-foreground">
            {t('calendar.field.participantsHint')}
          </p>
        </fieldset>
      ) : null}

      {!onlyDay && (wasPrivate || (shared && (mode === 'new' || mayMakePrivate))) ? (
        <div>
          <label className="flex min-h-11 cursor-pointer items-center gap-3">
            <Checkbox
              checked={form.onlyMe}
              onCheckedChange={(v) => patch({ onlyMe: v === true })}
              aria-describedby={`${id}-private-hint`}
              className="focus-visible:ring-mod-calendar/40 data-checked:border-mod-calendar data-checked:bg-mod-calendar data-checked:text-on-accent"
            />
            <span>{t('calendar.private')}</span>
          </label>
          <p id={`${id}-private-hint`} className="pl-9 text-sm text-muted-foreground">
            {t(privacyHint)}
          </p>
        </div>
      ) : null}

      <div className="flex flex-col pt-1 sm:flex-row sm:justify-end">
        <Button type="submit" disabled={busy}>
          {t(mode === 'new' ? 'calendar.create' : 'calendar.save')}
        </Button>
      </div>

      <ConfirmDialog
        open={confirming !== null}
        onOpenChange={(open) => !open && setConfirming(null)}
        title={t(confirming === 'single' ? 'calendar.single.title' : 'calendar.reset.title')}
        description={confirming === 'single' ? t('calendar.single.text', { day: fullDay(form.startsOn) }) : t('calendar.reset.text')}
        confirmLabel={t(confirming === 'single' ? 'calendar.single.confirm' : 'calendar.reset.confirm')}
        onConfirm={() => void save()}
      />
    </form>
  );
}
