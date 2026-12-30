import { lazy, Suspense, useCallback } from 'react';
import { Lock, Pencil, Pin, PinOff, Trash2, Users } from 'lucide-react';
import { t } from '@/shared/i18n';
import { dayLabel, localToday } from '@/shared/lib/days';
import { cn } from '@/shared/lib/utils';
import { useToday } from '@/shared/lib/useToday';
import { useData } from '@/shared/sync/DataProvider';
import { BackButton } from '@/shared/ui/back-button';
import { Button } from '@/shared/ui/button';
import { PageHeader } from '@/shared/ui/page-header';
import { rawColor } from '../data/colors';
import { showError } from '../data/hooks';
import { checkItem, setPinned } from '../data/repository';
import { withoutTitleLine } from '../data/markdown';
import type { NoteRow } from '../data/tables';

import { colorName, NoteDot } from './NoteColors';

const NoteBody = lazy(() => import('./NoteBody'));

/** Leseansicht: Häkchen lassen sich direkt antippen, alles andere über „Bearbeiten“. */
export function NoteReader({
  note,
  creatorName,
  shared,
  fromSearch,
  onBack,
  onEdit,
  onDelete,
  onTag,
}: {
  note: NoteRow;
  /** null = selbst angelegt oder allein */
  creatorName: string | null;
  /** zeigt, wer die Notiz sieht (im persönlichen Haushalt überflüssig) */
  shared: boolean;
  /** aus der globalen Suche geöffnet: Dorthin führt der Pfeil zurück */
  fromSearch: boolean;
  onBack: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onTag: (tag: string) => void;
}) {
  const { db, userId, householdId, canWrite } = useData();
  const today = useToday();
  const { id, body_md: source } = note;
  const onCheck = useCallback(
    (offset: number, checked: boolean) => {
      checkItem(db, { userId, householdId }, id, { shown: source, offset, checked }).catch((e: unknown) => showError(e, 'Notiz abhaken'));
    },
    [db, userId, householdId, id, source],
  );
  const isPrivate = note.visibility === 'private';
  const color = rawColor(note.color);

  return (
    <article className="pc:max-w-3xl">
      <BackButton onClick={onBack}>{t(fromSearch ? 'notes.back.search' : 'notes.back')}</BackButton>
      <PageHeader
        notFirst
        title={note.title}
        actions={
          canWrite ? (
            <>
              <Button
                variant="outline"
                size="icon"
                aria-label={t(note.pinned ? 'notes.unpin' : 'notes.pin')}
                title={t(note.pinned ? 'notes.unpin' : 'notes.pin')}
                onClick={() => {
                  setPinned(db, { userId, householdId }, id, !note.pinned).catch((e: unknown) => showError(e, 'Notiz anheften'));
                }}
              >
                {note.pinned ? <PinOff /> : <Pin />}
              </Button>
              <Button variant="outline" size="icon" aria-label={t('notes.delete')} title={t('notes.delete')} onClick={onDelete}>
                <Trash2 />
              </Button>
              <Button onClick={onEdit}>
                <Pencil />
                {t('notes.edit')}
              </Button>
            </>
          ) : undefined
        }
      />
      <div role="group" aria-label={t('notes.meta')} className={cn('mb-4 border-b border-border pb-3 text-sm text-muted-foreground', color && 'border-b-4')} style={color ? { borderColor: color } : undefined}>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          {shared || isPrivate ? (
            <span className="inline-flex items-center gap-1.5">
              {isPrivate ? <Lock aria-hidden className="size-4" /> : <Users aria-hidden className="size-4" />}
              {t(isPrivate ? 'notes.private' : 'notes.shared')}
            </span>
          ) : null}
          {color ? (
            <span className="inline-flex items-center gap-1.5">
              <NoteDot color={note.color} />
              <span aria-hidden>{colorName(note.color!)}</span>
            </span>
          ) : null}
          <span>{t('notes.changed', { day: dayLabel(localToday(new Date(note.updated_at)), today) })}</span>
          {creatorName ? <span>{t('notes.by', { name: creatorName })}</span> : null}
        </div>
        {note.tags.length ? (
          <div className="-mb-2 flex flex-wrap gap-x-3">
            {note.tags.map((tag) => (
              <button
                key={tag}
                type="button"
                onClick={() => onTag(tag)}
                className="-mx-1 min-h-11 rounded-lg px-1 font-medium text-mod-notes hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
              >
                #{tag}
              </button>
            ))}
          </div>
        ) : null}
      </div>
      {source.trim() ? (
        <Suspense fallback={<div className="h-40" aria-busy="true" />}>
          <NoteBody text={withoutTitleLine(note.title, source)} onCheck={canWrite ? onCheck : null} />
        </Suspense>
      ) : (
        <p className="text-muted-foreground">{t('notes.empty')}</p>
      )}
    </article>
  );
}
