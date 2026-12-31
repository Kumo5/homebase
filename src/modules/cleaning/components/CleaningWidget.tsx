import { useMemo } from 'react';
import { assignableMembers, cleaningWeek, doneDay, doneViews, dutyOn, inTab, isCleaning, useTasks, type TaskView } from '@/modules/tasks/api';
import { t } from '@/shared/i18n';
import { addDays, dayLabel, mondayOf } from '@/shared/lib/days';
import { useToday } from '@/shared/lib/useToday';
import type { WidgetProps } from '@/shared/modules/types';
import type { HouseholdMember } from '@/shared/household/households';
import { WidgetSections } from '@/shared/ui/home-widget';
import { laterChores, memberName } from './describe';

const nameOf = (m: HouseholdMember) => (m.isMe ? t('tasks.you') : memberName(m));

/** Widget „Putzplan“. Mittel: wer dran ist und wie viel diese Woche schon erledigt ist. Breit: dazu, was offen ist. Groß: dazu, wer nächste Woche dran ist und was danach kommt */
export default function CleaningWidget({ size }: WidgetProps) {
  const data = useTasks();
  const today = useToday();
  const shown = useMemo(() => {
    if (!data) return null;
    const items = (tasks: readonly TaskView[]) =>
      tasks.map((task) => ({
        key: task.id,
        text: task.title,
        sub: [task.due_on && dayLabel(task.due_on, today), task.assignee && nameOf(task.assignee)].filter(Boolean).join(', '),
        private: task.visibility === 'private' && t('tasks.private'),
        urgent: Boolean(task.due_on && task.due_on < today) && t('tasks.overdueHint'),
      }));
    const { overdue, rest } = cleaningWeek(data.open, today);
    const done = doneViews(data.views, data.completions, data.names, data.myMembershipId).filter((d) => isCleaning(d.task) && doneDay(d) >= mondayOf(today)).length;
    const members = assignableMembers(data.members);
    const nextId = dutyOn(data.duty, addDays(today, 7), new Set(members.map((m) => m.id)));
    return {
      open: items([...overdue, ...rest]),
      later: items(laterChores(inTab(data.open, 'putzplan'), today)),
      done,
      all: done + overdue.length + rest.length,
      now: data.onDuty,
      next: data.onDuty ? members.find((m) => m.id === nextId) : undefined,
    };
  }, [data, today]);
  if (!shown) return null;
  const { done, all, now, next } = shown;
  const title = t(now ? 'cleaning.duty.now' : 'cleaning.view.woche');
  const week = (
    <div className="flex min-h-0 flex-1 flex-col justify-between gap-2">
      {now ? <Person>{nameOf(now)}</Person> : null}
      {all ? (
        <div className="grid gap-2">
          <p className="text-sm text-muted-foreground">{t('cleaning.progress', { done, all })}</p>
          <span aria-hidden className="block h-2.5 overflow-hidden rounded-full bg-muted">
            <span className="block h-full rounded-full bg-mod-cleaning" style={{ width: `${(done / all) * 100}%` }} />
          </span>
        </div>
      ) : (
        <p className="text-[15px] text-muted-foreground">{t('cleaning.progress.none')}</p>
      )}
    </div>
  );
  if (size === 'widget') {
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        <p className="text-sm text-muted-foreground">{title}</p>
        {week}
      </div>
    );
  }
  const open = { key: 'open', title: t('cleaning.open'), items: shown.open, empty: t('cleaning.week.none') };
  return (
    <WidgetSections
      size={size}
      sections={
        size === 'wide'
          ? [{ key: 'week', title, content: week }, open]
          : [
              { key: 'week', title, content: week },
              ...(next ? [{ key: 'next', title: t('cleaning.next'), content: <Person>{nameOf(next)}</Person> }] : []),
              open,
              { key: 'later', title: t('cleaning.later'), items: shown.later, empty: t('cleaning.later.none') },
            ]
      }
    />
  );
}

const Person = ({ children }: { children: string }) => <p className="line-clamp-2 text-[17px] leading-[22px] font-semibold [overflow-wrap:anywhere]">{children}</p>;
