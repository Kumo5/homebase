import { isDay, toDate } from '@/shared/lib/days';
import {
  formatRecurrence,
  MAX_INTERVAL,
  parseRecurrence,
  weekdayOf,
  type Frequency,
  type Recurrence,
  type Weekday,
} from '@/shared/recurrence/recurrence';
import type { TaskInput } from './repository';

/** Felder des Bearbeiten-Blatts, wie sie auf dem Bildschirm stehen */
export type TaskForm = {
  title: string;
  notes: string;
  dueOn: string;
  dueTime: string;
  freq: Frequency | '';
  interval: string;
  byDay: Weekday[];
  /** Wochentage von Hand gewählt? Sonst folgen sie dem Datum */
  daysChosen: boolean;
  until: string;
  assignedTo: string;
  onlyMe: boolean;
};

export function formFromTask(task: TaskInput): TaskForm {
  const rule = parseRecurrence(task.recurrence);
  return {
    title: task.title,
    notes: task.notes ?? '',
    dueOn: task.due_on ?? '',
    dueTime: task.due_time?.slice(0, 5) ?? '',
    freq: rule?.freq ?? '',
    interval: String(rule?.interval ?? 1),
    byDay: rule?.byDay.length ? rule.byDay : task.due_on ? [weekdayOf(task.due_on)] : [],
    daysChosen: Boolean(rule?.byDay.length && !(rule.byDay.length === 1 && task.due_on && rule.byDay[0] === weekdayOf(task.due_on))),
    until: rule?.until ?? '',
    assignedTo: task.assigned_to ?? '',
    onlyMe: task.visibility === 'private',
  };
}

/** Neues Datum: Solange niemand Wochentage von Hand gewählt hat, wandert der Wochentag mit */
export function withDate(form: TaskForm, dueOn: string): TaskForm {
  return { ...form, dueOn, byDay: isDay(dueOn) && !form.daysChosen ? [weekdayOf(dueOn)] : form.byDay };
}

/** Wiederholung gewählt: Ohne Datum geht es nicht, dann gilt heute */
export function withFrequency(form: TaskForm, freq: Frequency | '', today: string): TaskForm {
  const next = { ...form, freq };
  return freq && !form.dueOn ? withDate(next, today) : next;
}

/** Regel aus dem Formular; null = keine Wiederholung oder Angaben ungültig */
export function ruleFromForm(form: TaskForm, original: Pick<TaskInput, 'due_on' | 'recurrence'>): Recurrence | null {
  const interval = Number(form.interval);
  if (!form.freq || !isDay(form.dueOn) || !validInterval(form.interval)) return null;
  const monthly = form.freq === 'MONTHLY' || form.freq === 'YEARLY';
  // Unverändertes Datum: den gemerkten Tag behalten (31., auch wenn der Termin gerade auf dem 28. Februar steht)
  const remembered = form.dueOn === original.due_on ? (parseRecurrence(original.recurrence)?.byMonthDay ?? null) : null;
  return {
    freq: form.freq,
    interval,
    byDay: form.freq === 'WEEKLY' ? form.byDay : [],
    byMonthDay: monthly ? (remembered ?? toDate(form.dueOn).getDate()) : null,
    until: isDay(form.until) ? form.until : null,
  };
}

export function validInterval(value: string): boolean {
  return /^[1-9][0-9]{0,2}$/.test(value.trim()) && Number(value) <= MAX_INTERVAL;
}

export type FormErrors = Partial<Record<'title' | 'dueOn' | 'interval' | 'until', true>>;

export function formErrors(form: TaskForm): FormErrors {
  const errors: FormErrors = {};
  if (!form.title.trim()) errors.title = true;
  if (form.dueOn && !isDay(form.dueOn)) errors.dueOn = true;
  if (form.freq) {
    if (!form.dueOn) errors.dueOn = true;
    if (!validInterval(form.interval)) errors.interval = true;
    if (form.until && (!isDay(form.until) || form.until < form.dueOn)) errors.until = true;
  }
  return errors;
}

export function inputFromForm(form: TaskForm, original: Pick<TaskInput, 'due_on' | 'recurrence'>): TaskInput {
  const rule = ruleFromForm(form, original);
  return {
    title: form.title,
    notes: form.notes,
    due_on: form.dueOn || null,
    due_time: form.dueTime || null,
    recurrence: rule ? formatRecurrence(rule) : null,
    assigned_to: form.assignedTo || null,
    visibility: form.onlyMe ? 'private' : 'household',
  };
}
