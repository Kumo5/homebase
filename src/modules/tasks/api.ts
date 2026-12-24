/**
 * Öffentliche Schnittstelle der Aufgaben für andere Module (Regel: Module importieren voneinander nur api.ts).
 * Nutzer: Kalender (6b), der Aufgaben und Putzplan an ihren Tagen zeigt und abhaken lässt.
 */
import { isCleaning, type TaskView } from './data/views';

export { TaskItem, tasksCheckbox } from './components/TaskItem';
export { calendarTasks, type TaskEntry } from './data/calendar';
export { useTasks } from './data/hooks';
export { completeTask } from './data/repository';

/** Modul-ID (zum Prüfen, ob die Aufgaben auf diesem Gerät ausgeblendet sind) */
export const TASKS_MODULE_ID = 'tasks';

/** Adresse, die die Aufgabe in ihrem Reiter öffnet */
export const taskAddress = (task: TaskView) => `/aufgaben?ansicht=${isCleaning(task) ? 'putzplan' : 'alle'}&aufgabe=${task.id}`;
