import { useId } from 'react';
import { ListTodo, Check } from 'lucide-react';
import type { HouseholdMember } from '@/shared/household/households';
import { t } from '@/shared/i18n';
import { cn } from '@/shared/lib/utils';

const chip = 'min-h-11 rounded-full border border-border bg-card font-medium focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none';

/** Aufgaben ein- und ausblenden, nach Person filtern. Was fehlt, hat hier nichts zu wählen. */
export function FilterBar({
  tasks,
  members,
  person,
  onPerson,
}: {
  tasks: { shown: boolean; onToggle: () => void } | null;
  /** leer, wenn man allein im Haushalt ist */
  members: readonly HouseholdMember[];
  person: string | null;
  onPerson: (id: string | null) => void;
}) {
  const id = useId();
  if (!tasks && !members.length) return null;
  return (
    <div className="flex flex-wrap items-center gap-2">
      {tasks ? (
        <button
          type="button"
          aria-pressed={tasks.shown}
          onClick={tasks.onToggle}
          className={cn(chip, 'flex items-center gap-2 px-4 text-sm transition-colors', tasks.shown ? 'border-mod-tasks bg-mod-tasks/10' : 'text-muted-foreground')}
        >
          {tasks.shown ? <Check aria-hidden className="size-4 text-mod-tasks" /> : <ListTodo aria-hidden className="size-4" />}
          {t('calendar.tasks')}
        </button>
      ) : null}
      {members.length ? (
        <>
          <label htmlFor={id} className="sr-only">
            {t('calendar.person.label')}
          </label>
          <select
            id={id}
            value={person ?? ''}
            onChange={(event) => onPerson(event.target.value || null)}
            // 16 px Schrift: Bei kleinerer zoomt das iPhone beim Antippen hinein
            className={cn(chip, 'max-w-48 min-w-0 px-3 text-base', person && 'border-mod-calendar bg-mod-calendar/10')}
          >
            <option value="">{t('calendar.person.all')}</option>
            {members.map((m) => (
              <option key={m.id} value={m.id}>
                {m.isMe ? t('calendar.person.me') : (m.name ?? t('members.unnamed'))}
              </option>
            ))}
          </select>
        </>
      ) : null}
    </div>
  );
}
