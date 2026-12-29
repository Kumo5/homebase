import { getDaysInMonth } from 'date-fns';
import { addDays, isDay, toDate } from '@/shared/lib/days';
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
import type { TaskView } from './views';

/**
 * Felder des Bearbeiten-Blatts, wie sie auf dem Bildschirm stehen. Bei Wiederholungen ergibt sich der Termin aus dem
 * Rhythmus (täglich: heute, wöchentlich: der nächste gewählte Wochentag …), man muss ihn nicht eintragen.
 */
export type TaskForm = {
  title: string;
  notes: string;
  categoryId: string;
  dueOn: string;
  /** Hat jemand das Datum selbst gewählt? Vorbelegtes zählt nicht */
  dateChosen: boolean;
  /** Termin kommt aus dem Rhythmus und wandert mit ihm */
  dateAuto: boolean;
  /** Datum, das bei „Einmalig“ wieder gilt, solange der Termin nur aus dem Rhythmus kam */
  onceOn: string;
  dueTime: string;
  freq: Frequency | '';
  interval: string;
  byDay: Weekday[];
  /** Wochentage von Hand gewählt? Sonst folgen sie dem Datum */
  daysChosen: boolean;
  /** monatlich/jährlich: gewünschter Tag 1–31 (31 = im Februar der letzte) */
  monthDay: number;
  /** jährlich: 1–12 */
  month: number;
  /** nächster Termin ab dem Tag des Erledigens */
  afterDone: boolean;
  /** „Fest“ oder „ab Erledigung“ selbst gewählt? Sonst richtet es sich bei neuen Aufgaben nach der Kategorie */
  modeChosen: boolean;
  until: string;
  assignedTo: string;
  rotating: boolean;
  /** Mitgliedschaften in der Reihenfolge, in der sie dran sind */
  rotation: string[];
  onlyMe: boolean;
};

export function formFromTask(task: TaskInput, isNew = false): TaskForm {
  const rule = parseRecurrence(task.recurrence);
  const due = task.due_on ?? '';
  return {
    title: task.title,
    notes: task.notes ?? '',
    categoryId: task.category_id ?? '',
    dueOn: due,
    dateChosen: !isNew && Boolean(due),
    dateAuto: isNew && Boolean(rule),
    onceOn: isNew && rule ? '' : due,
    dueTime: task.due_time?.slice(0, 5) ?? '',
    freq: rule?.freq ?? '',
    interval: String(rule?.interval ?? 1),
    byDay: rule?.byDay.length ? rule.byDay : due ? [weekdayOf(due)] : [],
    daysChosen: Boolean(rule?.byDay.length && !(rule.byDay.length === 1 && due && rule.byDay[0] === weekdayOf(due))),
    ...dayAndMonth(due || '2000-01-01'),
    ...(rule?.byMonthDay ? { monthDay: rule.byMonthDay } : {}),
    afterDone: task.repeat_mode === 'after_done',
    modeChosen: !isNew && Boolean(rule),
    until: rule?.until ?? '',
    assignedTo: task.assigned_to ?? '',
    rotating: Boolean(task.rotation?.length),
    rotation: task.rotation ?? [],
    onlyMe: task.visibility === 'private',
  };
}

function dayAndMonth(day: string): Pick<TaskForm, 'monthDay' | 'month'> {
  const date = toDate(day);
  return { monthDay: date.getDate(), month: date.getMonth() + 1 };
}

/** Wochentag, Tag und Monat nach einem Datum ausrichten; selbst gewählte Wochentage bleiben */
function followDate(form: TaskForm, day: string): TaskForm {
  return { ...form, byDay: form.daysChosen && form.byDay.length ? form.byDay : [weekdayOf(day)], ...dayAndMonth(day) };
}

/** Datum von Hand gewählt */
export function withDate(form: TaskForm, dueOn: string): TaskForm {
  const next = { ...form, dueOn, onceOn: dueOn, dateChosen: Boolean(dueOn), dateAuto: false };
  return isDay(dueOn) ? followDate(next, dueOn) : next;
}

/**
 * Wiederholung gewählt. Zurück auf „Einmalig“ verschwindet ein nur errechnetes Datum wieder.
 * `cleaning`: Liegt die Aufgabe im Putzplan? Dann ist „ab Erledigung“ vorbelegt, auch bei bisher einmaligen.
 */
export function withFrequency(form: TaskForm, freq: Frequency | '', today: string, cleaning = form.afterDone): TaskForm {
  if (!freq) return { ...form, freq, dueOn: form.dateAuto ? form.onceOn : form.dueOn, dateAuto: false };
  if (form.freq) return withRhythm(form, { freq }, today);
  const start = isDay(form.dueOn) ? form.dueOn : today;
  const next = followDate({ ...form, freq, afterDone: form.modeChosen ? form.afterDone : cleaning, onceOn: form.dueOn, dateAuto: !form.dateChosen }, start);
  return withRhythm(next, {}, today);
}

/** Rhythmus geändert: Der Termin wandert mit, außer er passt noch und wurde von Hand gewählt (oder bestand schon) */
export function withRhythm(
  form: TaskForm,
  change: Partial<Pick<TaskForm, 'freq' | 'byDay' | 'daysChosen' | 'monthDay' | 'month' | 'afterDone' | 'modeChosen'>>,
  today: string,
): TaskForm {
  const next = { ...form, ...change };
  if (!next.freq) return next;
  if (next.freq === 'YEARLY') next.monthDay = Math.min(next.monthDay, longestMonth(next.month));
  if (!next.dateAuto && isDay(next.dueOn) && fitsRhythm(next, next.dueOn)) return next;
  return { ...next, dueOn: firstDate(next, today), dateAuto: true };
}

/** Kategorie gewählt: Neue Putzaufgaben sind „ab Erledigung“ vorbelegt, bis jemand selbst wählt */
export function withCategory(form: TaskForm, categoryId: string, cleaning: boolean, today: string): TaskForm {
  const next = { ...form, categoryId };
  return form.modeChosen || form.afterDone === cleaning ? next : withRhythm(next, { afterDone: cleaning }, today);
}

/** Tage, die ein Monat höchstens hat (Februar: 29) */
export function longestMonth(month: number): number {
  return getDaysInMonth(new Date(2024, month - 1, 1));
}

/** Tag im Monat des Datums, höchstens der letzte */
function inMonth(year: number, month: number, monthDay: number): string {
  const last = getDaysInMonth(new Date(year, month - 1, 1));
  return `${year}-${String(month).padStart(2, '0')}-${String(Math.min(monthDay, last)).padStart(2, '0')}`;
}

function fitsRhythm(form: TaskForm, day: string): boolean {
  if (form.afterDone || form.freq === 'DAILY') return true;
  if (form.freq === 'WEEKLY') return form.byDay.includes(weekdayOf(day));
  const [year, month] = day.split('-').map(Number) as [number, number];
  return day === inMonth(year, form.freq === 'YEARLY' ? form.month : month, form.monthDay);
}

/** Erster Termin ab heute, der zum Rhythmus passt */
function firstDate(form: TaskForm, today: string): string {
  if (form.afterDone || form.freq === 'DAILY') return today;
  if (form.freq === 'WEEKLY') {
    for (let i = 0; i < 7; i++) if (form.byDay.includes(weekdayOf(addDays(today, i)))) return addDays(today, i);
    return today;
  }
  const [year, month] = today.split('-').map(Number) as [number, number];
  if (form.freq === 'YEARLY') {
    const thisYear = inMonth(year, form.month, form.monthDay);
    return thisYear >= today ? thisYear : inMonth(year + 1, form.month, form.monthDay);
  }
  const thisMonth = inMonth(year, month, form.monthDay);
  if (thisMonth >= today) return thisMonth;
  return month === 12 ? inMonth(year + 1, 1, form.monthDay) : inMonth(year, month + 1, form.monthDay);
}

/** Regel aus dem Formular; null = keine Wiederholung oder Angaben ungültig */
export function ruleFromForm(form: TaskForm): Recurrence | null {
  if (!form.freq || !isDay(form.dueOn) || !validInterval(form.interval)) return null;
  const monthly = form.freq === 'MONTHLY' || form.freq === 'YEARLY';
  return {
    freq: form.freq,
    interval: Number(form.interval),
    // Ab Erledigung zählt nur der Abstand, feste Tage ergeben dabei keinen Sinn
    byDay: form.freq === 'WEEKLY' && !form.afterDone ? form.byDay : [],
    byMonthDay: monthly && !form.afterDone ? form.monthDay : null,
    until: isDay(form.until) ? form.until : null,
  };
}

export function validInterval(value: string): boolean {
  return /^[1-9][0-9]{0,2}$/.test(value.trim()) && Number(value) <= MAX_INTERVAL;
}

/** Reihum geht nur gemeinsam und mit Wiederholung */
export function isRotating(form: TaskForm): boolean {
  return form.rotating && Boolean(form.freq) && !form.onlyMe;
}

export type FormErrors = Partial<Record<'title' | 'dueOn' | 'interval' | 'until' | 'rotation', true>>;

export function formErrors(form: TaskForm): FormErrors {
  const errors: FormErrors = {};
  if (!form.title.trim()) errors.title = true;
  if (form.dueOn && !isDay(form.dueOn)) errors.dueOn = true;
  if (form.freq) {
    if (!form.dueOn) errors.dueOn = true;
    if (!validInterval(form.interval)) errors.interval = true;
    if (form.until && (!isDay(form.until) || form.until < form.dueOn)) errors.until = true;
  }
  if (isRotating(form) && form.rotation.length < 2) errors.rotation = true;
  return errors;
}

export function inputFromForm(form: TaskForm): TaskInput {
  const rule = ruleFromForm(form);
  const rotating = isRotating(form);
  return {
    title: form.title,
    notes: form.notes,
    due_on: form.dueOn || null,
    due_time: form.dueTime || null,
    recurrence: rule ? formatRecurrence(rule) : null,
    assigned_to: (rotating && !form.rotation.includes(form.assignedTo) ? form.rotation[0] : form.assignedTo) || null,
    visibility: form.onlyMe ? 'private' : 'household',
    category_id: form.categoryId || null,
    // Bewusst null (nicht weglassen): Sonst bliebe „ab Erledigung“ auf dem Server stehen, wenn jemand Tage wählt
    repeat_mode: rule && form.afterDone ? 'after_done' : null,
    rotation: rotating ? form.rotation : null,
  };
}

/** Steht unter „Mehr“ schon etwas? Dann ist es im Blatt gleich offen. „Ab Erledigung“ ist im Putzplan das Übliche und zählt dort nicht. */
export function hasMore(form: TaskForm, cleaning: boolean): boolean {
  const repeats = form.freq !== '' && (Number(form.interval) !== 1 || form.until !== '' || form.afterDone !== cleaning);
  return repeats || Boolean((form.dueOn && form.dueTime) || form.notes.trim() || (!cleaning && form.categoryId));
}

/** Stand einer Aufgabe fürs Blatt */
export function toInput(task: TaskView, active: ReadonlySet<string>): TaskInput {
  const rotation = (task.rotation ?? []).filter((id) => active.has(id));
  return {
    title: task.title,
    notes: task.notes,
    due_on: task.due_on,
    due_time: task.due_time?.slice(0, 5) ?? null,
    recurrence: task.recurrence,
    // Wer nicht mehr dabei ist, zählt als „niemand“. Der Wochendienst steht nie in der Aufgabe.
    assigned_to: task.onDuty ? null : (task.assignee?.id ?? null),
    visibility: task.visibility,
    category_id: task.category?.id ?? null,
    repeat_mode: task.repeat_mode ?? null,
    // Nur wer noch dabei ist; bleibt höchstens einer übrig, ist es keine Runde mehr
    rotation: rotation.length > 1 ? rotation : null,
  };
}
