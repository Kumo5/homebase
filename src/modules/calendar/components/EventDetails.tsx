import type { ReactNode } from 'react';
import { BellRing, CalendarClock, Lock, MapPin, NotebookPen, Pencil, Repeat, RotateCcw, Trash2, UsersRound } from 'lucide-react';
import type { HouseholdMember } from '@/shared/household/households';
import { t } from '@/shared/i18n';
import { dayLabel } from '@/shared/lib/days';
import { cn } from '@/shared/lib/utils';
import { describeRecurrence, parseRecurrence } from '@/shared/recurrence/recurrence';
import { Button } from '@/shared/ui/button';
import { colorClasses } from '@/shared/ui/colors';
import { SheetDescription, SheetHeader, SheetTitle } from '@/shared/ui/sheet';
import type { Occurrence } from '../data/occurrences';
import { longWhen, participantNames, reminderText } from './describe';

function Row({ icon: Icon, label, children }: { icon: typeof Lock; label: string; children: ReactNode }) {
  return (
    <div className="flex gap-3">
      <dt className="pt-0.5">
        <Icon aria-hidden className="size-5 text-mod-calendar" />
        <span className="sr-only">{label}</span>
      </dt>
      <dd className="min-w-0 flex-1 [overflow-wrap:anywhere]">{children}</dd>
    </div>
  );
}

/** Einzelheiten zum Lesen, für Gäste ohne Knöpfe */
export function EventDetails({
  item,
  today,
  members,
  creator,
  cancelled,
  readOnly,
  onEdit,
  onDelete,
  onReset,
  onRestore,
}: {
  item: Occurrence;
  today: string;
  members: readonly HouseholdMember[];
  /** fertiger Satz „Angelegt von …“ oder null */
  creator: string | null;
  /** abgesagte Tage der Serie ab heute */
  cancelled: readonly string[];
  readOnly: boolean;
  onEdit: () => void;
  onDelete: () => void;
  onReset: () => void;
  onRestore: (day: string) => void;
}) {
  const rule = parseRecurrence(item.event.recurrence);
  const names = participantNames(item.participants, members);
  const [first, ...rest] = longWhen(item);
  return (
    <div className="flex flex-col gap-5 px-4 pb-4">
      <SheetHeader className="px-0 pr-12 pb-0">
        <SheetTitle className="flex items-stretch gap-3 text-[19px] font-semibold">
          <span aria-hidden className={cn('w-1.5 shrink-0 rounded-full', colorClasses(item.color).swatch)} />
          <span className="min-w-0 [overflow-wrap:anywhere]">{item.title}</span>
        </SheetTitle>
        <SheetDescription className={creator ? undefined : 'sr-only'}>{creator ?? t('module.calendar')}</SheetDescription>
      </SheetHeader>

      <dl className="flex flex-col gap-4">
        <Row icon={CalendarClock} label={t('calendar.detail.when')}>
          <span className="block">{first}</span>
          {rest.map((line) => (
            <span key={line} className="block text-muted-foreground">
              {line}
            </span>
          ))}
        </Row>
        {rule ? (
          <Row icon={Repeat} label={t('calendar.detail.repeat')}>
            {describeRecurrence(rule)}
          </Row>
        ) : null}
        {item.event.reminder_minutes != null ? (
          <Row icon={BellRing} label={t('calendar.field.reminder')}>
            {reminderText(item.event.reminder_minutes, !item.start_time)}
          </Row>
        ) : null}
        {item.location ? (
          <Row icon={MapPin} label={t('calendar.detail.place')}>
            {item.location}
          </Row>
        ) : null}
        {names.length ? (
          <Row icon={UsersRound} label={t('calendar.with')}>
            {names.join(', ')}
          </Row>
        ) : null}
        {item.notes ? (
          <Row icon={NotebookPen} label={t('calendar.detail.notes')}>
            <span className="whitespace-pre-wrap">{item.notes}</span>
          </Row>
        ) : null}
        {item.event.visibility === 'private' ? (
          <Row icon={Lock} label={t('calendar.private')}>
            {t('calendar.private')}
          </Row>
        ) : null}
      </dl>

      {item.changed ? (
        <div className="flex flex-wrap items-center gap-x-3 rounded-xl bg-muted py-1 pr-1 pl-4">
          <p className="flex-1 basis-48 py-2 text-sm text-muted-foreground">{t('calendar.detail.changedHint')}</p>
          {readOnly ? null : (
            <Button type="button" variant="ghost" onClick={onReset}>
              <RotateCcw />
              {t('calendar.detail.reset')}
            </Button>
          )}
        </div>
      ) : null}

      {cancelled.length ? (
        <section className="flex flex-col gap-1">
          <h3 className="text-sm font-semibold text-muted-foreground">{t('calendar.detail.cancelled')}</h3>
          <ul className="flex flex-col">
            {cancelled.map((day) => (
              <li key={day} className="flex min-h-11 items-center justify-between gap-3">
                <span className="line-through decoration-muted-foreground">{dayLabel(day, today)}</span>
                {readOnly ? null : (
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => onRestore(day)}
                    aria-label={t('calendar.detail.restoreLabel', { day: dayLabel(day, today) })}
                  >
                    {t('calendar.detail.restore')}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {readOnly ? null : (
        <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-between">
          <Button type="button" variant="ghost" className="text-destructive" onClick={onDelete}>
            <Trash2 />
            {t('calendar.delete')}
          </Button>
          <Button type="button" onClick={onEdit}>
            <Pencil />
            {t('calendar.edit')}
          </Button>
        </div>
      )}
    </div>
  );
}
