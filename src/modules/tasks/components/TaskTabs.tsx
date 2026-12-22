import { ListTodo, SprayCan } from 'lucide-react';
import { t } from '@/shared/i18n';
import { cn } from '@/shared/lib/utils';
import type { TaskTab } from '../data/views';

const TABS = [
  { tab: 'todos', icon: ListTodo, label: 'tasks.tab.todos' },
  { tab: 'putzplan', icon: SprayCan, label: 'tasks.plan.title' },
] as const;

/** Die zwei Reiter der Seite. Ein Punkt am anderen Reiter: Dort ist heute etwas für mich (oder für niemanden) fällig. */
export function TaskTabs({ active, due, onChange }: { active: TaskTab; due: Record<TaskTab, boolean>; onChange: (tab: TaskTab) => void }) {
  return (
    <div role="group" aria-label={t('tasks.tab.label')} className="grid grid-cols-2 border-b border-border">
      {TABS.map(({ tab, icon: Icon, label }) => (
        <button
          key={tab}
          type="button"
          aria-pressed={active === tab}
          onClick={() => onChange(tab)}
          className={cn(
            '-mb-px flex min-h-12 items-center justify-center gap-2 rounded-t-lg border-b-3 px-2 text-[17px] transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none',
            active === tab ? 'border-primary font-semibold' : 'border-transparent font-medium text-muted-foreground hover:text-foreground',
          )}
        >
          <Icon aria-hidden className={cn('size-5', active === tab && 'text-mod-tasks')} />
          {t(label)}
          {active !== tab && due[tab] ? (
            <>
              <span aria-hidden className="size-2.5 shrink-0 rounded-full bg-prio-orange" />
              <span className="sr-only">, {t('tasks.tab.due')}</span>
            </>
          ) : null}
        </button>
      ))}
    </div>
  );
}
