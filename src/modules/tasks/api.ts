/**
 * Öffentliche Schnittstelle der Aufgaben für andere Module (Regel: Module importieren voneinander nur api.ts).
 * Nutzer: Kalender (Aufgaben und Putzplan an ihren Tagen) und Putzplan (`modules/cleaning`, eigene Oberfläche auf denselben Tabellen).
 */
import { isCleaning, type TaskView } from './data/views';

export { CategoryBadge } from './components/categoryStyle';
export { CategoryManager } from './components/CategoryManager';
export { DoneItem, TaskItem, tasksCheckbox } from './components/TaskItem';
export { SearchField, Section, ViewSwitch } from './components/TaskList';
export { RotationFields } from './components/TaskSheet';
export { showError, useTaskEditor } from './components/useTaskEditor';
export { calendarTasks, type TaskEntry } from './data/calendar';
export { dutyOn, dutyText, saveDuty, type DutyInput } from './data/duty';
export { useCategorySetup, useTasks, type TasksData } from './data/hooks';
export { completeTask, EMPTY_TASK, type TaskInput } from './data/repository';
export type { CategoryRow, CompletionRow } from './data/tables';
export { assignableMembers, cleaningPlan, cleaningWeek, doneDay, doneViews, inTab, isCleaning, searchTab, type CleaningArea, type TaskView } from './data/views';
export { searchIn } from './search';

/** Modul-ID (zum Prüfen, ob die Aufgaben auf diesem Gerät ausgeblendet sind) */
export const TASKS_MODULE_ID = 'tasks';
export const CLEANING_MODULE_ID = 'cleaning';

/** Adresse, die die Aufgabe in ihrem Bereich öffnet */
export const taskAddress = (task: TaskView) => `${isCleaning(task) ? '/putzplan?ansicht=bereiche' : '/aufgaben?ansicht=alle'}&aufgabe=${task.id}`;
