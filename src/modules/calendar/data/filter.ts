import type { MoneyEntry } from '@/modules/finance/api';
import type { TaskEntry } from '@/modules/tasks/api';
import type { HouseholdMember } from '@/shared/household/households';
import type { EventRow } from './tables';

/** Gewählte Person (Mitgliedschaft) */
export type PersonFilter = Pick<HouseholdMember, 'id' | 'isMe'>;

/**
 * Gehört der Termin zu dieser Person? Ohne eingetragene Person bleibt er sichtbar, weil er alle betreffen kann; wer nicht
 * mehr dabei ist, zählt nicht. „Nur für mich“ gehört immer zu mir.
 */
export function eventMatches(item: { participants: readonly string[]; event: Pick<EventRow, 'visibility'> }, person: PersonFilter, active: ReadonlySet<string>): boolean {
  if (item.event.visibility === 'private') return person.isMe;
  const present = item.participants.filter((id) => active.has(id));
  return !present.length || present.includes(person.id);
}

/** Dasselbe für Aufgaben: Ohne Zuständige bleiben sie sichtbar */
export function taskMatches({ task }: Pick<TaskEntry, 'task'>, person: PersonFilter): boolean {
  if (task.visibility === 'private') return person.isMe;
  return !task.assignee || task.assignee.id === person.id;
}

/** Gemeinsame Finanzen gehören niemandem allein und bleiben sichtbar, private gehören zu mir */
export const moneyMatches = ({ row }: Pick<MoneyEntry, 'row'>, person: PersonFilter): boolean => row.visibility !== 'private' || person.isMe;

const TASKS_KEY = 'homebase.calendar.tasks';
const MONEY_KEY = 'homebase.calendar.finance';
const DISHES_KEY = 'homebase.calendar.dishes';

function shows(key: string): boolean {
  try {
    return localStorage.getItem(key) !== '0';
  } catch {
    return true;
  }
}

function remember(key: string, show: boolean): void {
  try {
    localStorage.setItem(key, show ? '1' : '0');
  } catch {
    // privater Modus: gilt dann nur, solange die Seite offen ist
  }
}

/** Aufgaben im Kalender zeigen? Je Gerät gemerkt, anfangs an */
export const showsTasks = () => shows(TASKS_KEY);
export const rememberTasks = (show: boolean) => remember(TASKS_KEY, show);
/** Abbuchungen und Kündigungsfristen zeigen? Ebenso */
export const showsMoney = () => shows(MONEY_KEY);
export const rememberMoney = (show: boolean) => remember(MONEY_KEY, show);
/** Geplante Gerichte zeigen? Ebenso. Der Personenfilter blendet sie nie aus. */
export const showsDishes = () => shows(DISHES_KEY);
export const rememberDishes = (show: boolean) => remember(DISHES_KEY, show);
