import { Plus, SprayCan } from 'lucide-react';
import { cleaningWeek, completeTask, inTab, showError, tasksCheckbox, useTasks, type TaskView } from '@/modules/tasks/api';
import { t } from '@/shared/i18n';
import { dayLabel } from '@/shared/lib/days';
import { useToday } from '@/shared/lib/useToday';
import { cn } from '@/shared/lib/utils';
import type { TileProps } from '@/shared/modules/types';
import { useData } from '@/shared/sync/DataProvider';
import { Checkbox } from '@/shared/ui/checkbox';
import { HomeTile, HomeTileSkeleton, TileAction, TileDot, TileFrame, TileLink, TileLock, TileSection, TileSections, TileText } from '@/shared/ui/home-tile';
import { dutyLine, laterChores } from './describe';

/**
 * Kachel „Putzplan“ (Regel in docs/DESIGN.md): was bis Sonntag offen ist und mir oder niemandem zugeteilt ist, direkt abhakbar. Roter Punkt = überfällig.
 * Breit und Groß zeigen daneben, was danach kommt; bei angeschaltetem Wochendienst steht dort auch, wer dran ist.
 */
export default function CleaningTile({ size }: TileProps) {
  const { db, userId, householdId, canWrite } = useData();
  const data = useTasks();
  const today = useToday();
  if (!data) return <HomeTileSkeleton size={size} />;

  const week = cleaningWeek(data.open, today).mine;
  const line = (task: TaskView) => (
    <div className="flex items-center gap-1">
      {canWrite ? (
        <Checkbox
          checked={false}
          onCheckedChange={() => {
            completeTask(db, { userId, householdId }, task.id, task.due_on).catch((e: unknown) => showError(e, 'Putzaufgabe abhaken'));
          }}
          aria-label={t('tasks.check', { title: task.title })}
          className={cn(tasksCheckbox, 'ml-3 shrink-0')}
        />
      ) : null}
      <TileLink to={`/putzplan?ansicht=bereiche${canWrite ? `&aufgabe=${task.id}` : ''}`} className="flex-1">
        <TileText sub={[task.category?.name, task.due_on && dayLabel(task.due_on, today)].filter(Boolean).join(', ')}>{task.title}</TileText>
        {task.visibility === 'private' ? <TileLock label={t('tasks.private')} /> : null}
        {task.due_on && task.due_on < today ? <TileDot color="red" label={t('tasks.overdueHint')} /> : null}
      </TileLink>
    </div>
  );
  const head = {
    title: t('module.cleaning'),
    icon: SprayCan,
    accent: 'cleaning',
    to: '/putzplan',
    footer: (
      <>
        <TileAction to="/putzplan?ansicht=woche" className="text-muted-foreground">
          {t('cleaning.view.woche')}
        </TileAction>
        <TileAction to="/putzplan?ansicht=bereiche" className="text-muted-foreground">
          {t('cleaning.view.bereiche')}
        </TileAction>
        {canWrite ? (
          <TileAction to="/putzplan?ansicht=bereiche&neu=putzaufgabe" aria-label={t('cleaning.new')} className="ml-auto">
            <Plus aria-hidden className="size-4 text-mod-cleaning" />
            {t('tasks.tile.newShort')}
          </TileAction>
        ) : null}
      </>
    ),
  } as const;

  if (size === 'small') {
    return (
      <HomeTile {...head} label={t('cleaning.view.woche')} items={week} itemKey={(task) => task.id} empty={t('cleaning.week.none')} more="/putzplan">
        {line}
      </HomeTile>
    );
  }
  const duty = dutyLine(data.onDuty);
  return (
    <TileFrame {...head} size={size}>
      <TileSections size={size}>
        {[
          (room) => (
            <TileSection
              title={[t('cleaning.view.woche'), duty].filter(Boolean).join(': ')}
              to="/putzplan?ansicht=woche"
              more="/putzplan?ansicht=woche"
              room={room}
              items={week}
              itemKey={(task) => task.id}
              empty={t('cleaning.week.none')}
            >
              {line}
            </TileSection>
          ),
          (room) => (
            <TileSection
              title={t('cleaning.later')}
              to="/putzplan?ansicht=bereiche"
              more="/putzplan?ansicht=bereiche"
              room={room}
              items={laterChores(inTab(data.open, 'putzplan'), today)}
              itemKey={(task) => task.id}
              empty={t('cleaning.later.none')}
            >
              {line}
            </TileSection>
          ),
        ]}
      </TileSections>
    </TileFrame>
  );
}
