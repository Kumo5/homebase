import { addDays, daysBetween, isDay, toDate } from '@/shared/lib/days';
import {
  formatRecurrence,
  MAX_INTERVAL,
  parseRecurrence,
  weekdayOf,
  type Frequency,
  type Recurrence,
  type Weekday,
} from '@/shared/recurrence/recurrence';
import type { ColorName } from '@/shared/ui/colors';
import type { Reminder } from './reminder';
import type { EventInput } from './repository';
import { isEventDay, MAX_DURATION_DAYS } from './tables';

/** Felder des Termin-Blatts, wie sie auf dem Bildschirm stehen. Der Beginn bestimmt den Rhythmus. */
export type EventForm = {
  title: string;
  allDay: boolean;
  startsOn: string;
  startTime: string;
  endsOn: string;
  /** freiwillig */
  endTime: string;
  freq: Frequency | '';
  interval: string;
  byDay: Weekday[];
  /** monatlich/jährlich: gewünschter Tag 1–31 (31 = im Februar der letzte) */
  monthDay: number;
  until: string;
  reminder: Reminder | null;
  location: string;
  notes: string;
  color: ColorName;
  participants: string[];
  onlyMe: boolean;
  /**
   * Letzter gültiger Beginn. Beim Tippen meldet das Datumsfeld Zwischenstände wie „0198-12-24“ oder leer; die Dauer
   * zählt deshalb immer von hier.
   */
  lastDay: string;
  lastTime: string;
};

const pad = (n: number) => String(n).padStart(2, '0');

/** Vorbelegung: heute zur nächsten vollen Stunde, spätabends morgen, nachts und an anderen Tagen 9 Uhr; jeweils eine Stunde */
export function newEvent(today: string, now = new Date(), day = today, atHour?: number): EventInput {
  const late = now.getHours() >= 22;
  const hour = atHour ?? (day === today && !late && now.getHours() >= 7 ? now.getHours() + 1 : 9);
  const start = atHour === undefined && day === today && late ? addDays(today, 1) : day;
  return {
    title: '',
    starts_on: start,
    start_time: `${pad(hour)}:00`,
    ends_on: hour === 23 ? addDays(start, 1) : start,
    end_time: `${pad((hour + 1) % 24)}:00`,
    location: null,
    notes: null,
    color: 'blau',
    participants: [],
    recurrence: null,
    reminder_minutes: null,
    visibility: 'household',
  };
}

/** Für einen ausdrücklich gewählten Tag: bleibt auch spätabends dort */
export function newEventOn(today: string, day: string, atHour?: number, now = new Date()): EventInput {
  const late = day === today && now.getHours() >= 22;
  return newEvent(today, now, day, atHour ?? (late ? 23 : undefined));
}

export function formFromInput(input: EventInput): EventForm {
  const rule = parseRecurrence(input.recurrence);
  return {
    title: input.title,
    allDay: !input.start_time,
    startsOn: input.starts_on,
    startTime: input.start_time?.slice(0, 5) ?? '',
    endsOn: input.ends_on,
    endTime: input.end_time?.slice(0, 5) ?? '',
    freq: rule?.freq ?? '',
    interval: String(rule?.interval ?? 1),
    byDay: rule?.byDay.length ? rule.byDay : [weekdayOf(input.starts_on)],
    monthDay: rule?.byMonthDay ?? toDate(input.starts_on).getDate(),
    until: rule?.until ?? '',
    reminder: input.reminder_minutes,
    location: input.location ?? '',
    notes: input.notes ?? '',
    color: input.color,
    participants: input.participants,
    onlyMe: input.visibility === 'private',
    lastDay: input.starts_on,
    lastTime: input.start_time?.slice(0, 5) ?? '',
  };
}

/** Beginn geändert: Das Ende wandert mit, die Dauer bleibt. Der Wochentag kommt dazu (bei nur einem wechselt er). */
export function withStart(form: EventForm, startsOn: string): EventForm {
  const next = { ...form, startsOn };
  if (!isEventDay(startsOn)) return next;
  next.lastDay = startsOn;
  next.endsOn = isEventDay(form.endsOn) ? addDays(startsOn, Math.max(0, daysBetween(form.lastDay, form.endsOn))) : startsOn;
  const weekday = weekdayOf(startsOn);
  if (form.byDay.length < 2) next.byDay = [weekday];
  else if (!form.byDay.includes(weekday)) next.byDay = [...form.byDay, weekday];
  next.monthDay = toDate(startsOn).getDate();
  return next;
}

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
const DAY = 24 * 60;

/** Uhrzeit des Beginns geändert: Das Ende wandert mit, notfalls über Mitternacht */
export function withStartTime(form: EventForm, startTime: string): EventForm {
  const next = { ...form, startTime };
  if (!TIME.test(startTime)) return next;
  next.lastTime = startTime;
  if (!TIME.test(form.lastTime) || !TIME.test(form.endTime) || !isEventDay(form.endsOn)) return next;
  const length = daysBetween(form.lastDay, form.endsOn) * DAY + minutes(form.endTime) - minutes(form.lastTime);
  if (length < 0) return next;
  const end = minutes(startTime) + length;
  next.endsOn = addDays(form.lastDay, Math.floor(end / DAY));
  next.endTime = `${pad(Math.floor((end % DAY) / 60))}:${pad(end % 60)}`;
  return next;
}

export function withAllDay(form: EventForm, allDay: boolean): EventForm {
  if (allDay || form.startTime) return { ...form, allDay };
  return { ...form, allDay, startTime: '09:00', lastTime: '09:00', endTime: '10:00' };
}

/** Wochentag an/aus. Fällt der Tag des Beginns weg, rückt der Beginn auf den nächsten gewählten; einer bleibt immer. */
export function toggleWeekday(form: EventForm, day: Weekday): EventForm {
  const byDay = form.byDay.includes(day) ? form.byDay.filter((d) => d !== day) : [...form.byDay, day];
  if (!byDay.length) return form;
  const next = { ...form, byDay };
  if (!isEventDay(form.startsOn) || byDay.includes(weekdayOf(form.startsOn))) return next;
  for (let i = 1; i < 7; i++) {
    const candidate = addDays(form.startsOn, i);
    if (byDay.includes(weekdayOf(candidate))) return { ...withStart(next, candidate), byDay };
  }
  return next;
}

/** Wiederholung gewählt; der Rhythmus richtet sich nach dem Beginn */
export function withFrequency(form: EventForm, freq: Frequency | ''): EventForm {
  if (!isEventDay(form.startsOn)) return { ...form, freq };
  return { ...form, freq, byDay: [weekdayOf(form.startsOn)], monthDay: toDate(form.startsOn).getDate() };
}

const validInterval = (value: string) => /^[1-9][0-9]{0,2}$/.test(value.trim()) && Number(value) <= MAX_INTERVAL;

/** Regel aus dem Formular; null = keine Wiederholung oder Angaben ungültig */
export function ruleFromForm(form: EventForm): Recurrence | null {
  if (!form.freq || !isEventDay(form.startsOn) || !validInterval(form.interval)) return null;
  return {
    freq: form.freq,
    interval: Number(form.interval),
    byDay: form.freq === 'WEEKLY' ? form.byDay : [],
    byMonthDay: form.freq === 'MONTHLY' || form.freq === 'YEARLY' ? form.monthDay : null,
    until: isDay(form.until) ? form.until : null,
  };
}

export type FormErrors = Partial<Record<'title' | 'startsOn' | 'startTime' | 'end' | 'tooLong' | 'interval' | 'until', true>>;

export function formErrors(form: EventForm): FormErrors {
  const errors: FormErrors = {};
  if (!form.title.trim()) errors.title = true;
  if (!isEventDay(form.startsOn)) errors.startsOn = true;
  if (!form.allDay && !TIME.test(form.startTime)) errors.startTime = true;
  if (!isEventDay(form.endsOn)) errors.end = true;
  else if (!errors.startsOn) {
    const days = daysBetween(form.startsOn, form.endsOn);
    if (days < 0 || (days === 0 && !form.allDay && form.endTime && form.endTime < form.startTime)) errors.end = true;
    else if (days > MAX_DURATION_DAYS) errors.tooLong = true;
  }
  if (form.freq) {
    if (!validInterval(form.interval)) errors.interval = true;
    if (form.until && (!isDay(form.until) || form.until < form.startsOn)) errors.until = true;
  }
  return errors;
}

export function inputFromForm(form: EventForm): EventInput {
  const rule = ruleFromForm(form);
  return {
    title: form.title,
    starts_on: form.startsOn,
    start_time: form.allDay ? null : form.startTime || null,
    ends_on: form.endsOn,
    end_time: form.allDay ? null : form.endTime || null,
    location: form.location,
    notes: form.notes,
    color: form.color,
    participants: form.onlyMe ? [] : form.participants,
    recurrence: rule ? formatRecurrence(rule) : null,
    reminder_minutes: form.reminder,
    visibility: form.onlyMe ? 'private' : 'household',
  };
}
