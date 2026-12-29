import { useId, useState, type FormEvent } from 'react';
import { dutyOn, RotationFields, saveDuty, showError, type DutyInput, type TasksData } from '@/modules/tasks/api';
import type { HouseholdMember } from '@/shared/household/households';
import { t } from '@/shared/i18n';
import { useUnsaved } from '@/shared/lib/unsaved';
import { useData } from '@/shared/sync/DataProvider';
import { Button } from '@/shared/ui/button';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/shared/ui/sheet';
import { Switch } from '@/shared/ui/switch';

type Props = { duty: TasksData['duty']; /** ohne Gäste */ members: readonly HouseholdMember[]; today: string; onClose: () => void };

/** Blatt „Wochendienst“: an oder aus, Reihenfolge und wer diese Woche dran ist. Gilt für den ganzen Haushalt. */
export function DutySheet({ open, ...props }: Props & { open: boolean }) {
  return (
    <Sheet open={open} onOpenChange={(next) => !next && props.onClose()}>
      <SheetContent
        side="bottom"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          (event.currentTarget as HTMLElement | null)?.focus();
        }}
        className="mx-auto max-h-[92dvh] w-full max-w-lg overflow-y-auto sm:rounded-b-none"
      >
        {open ? <DutyFields {...props} /> : null}
      </SheetContent>
    </Sheet>
  );
}

function DutyFields({ duty, members, today, onClose }: Props) {
  const { db, userId, householdId } = useData();
  const id = useId();
  // Stand beim Öffnen: ausgeschaltet mit der letzten Reihenfolge, sonst als Vorschlag alle und eingeschaltet
  const [{ start, suggested }] = useState<{ start: DutyInput; suggested: boolean }>(() => {
    const active = new Set(members.map((m) => m.id));
    const kept = (duty?.members ?? []).filter((m) => active.has(m));
    if (!duty || kept.length < 2) {
      const all = members.map((m) => m.id);
      return { start: { active: duty ? duty.active : true, members: all, now: all[0] ?? '' }, suggested: true };
    }
    const now = dutyOn({ ...duty, active: true, deleted_at: null }, today, active) ?? kept[0]!;
    return { start: { active: duty.active, members: kept, now }, suggested: false };
  });
  const [form, setForm] = useState(start);
  const [busy, setBusy] = useState(false);
  const [invalid, setInvalid] = useState(false);
  useUnsaved(form);

  async function submit(event: FormEvent) {
    event.preventDefault();
    // Ausschalten lässt die Reihenfolge, wie sie ist: Ihre Felder sind dann nicht zu sehen
    const input = form.active ? form : { ...start, active: false };
    if (input.members.length < 2) return setInvalid(true);
    setBusy(true);
    try {
      await saveDuty(db, { userId, householdId }, { ...input, now: input.members.includes(input.now) ? input.now : input.members[0]! }, form.active && suggested ? null : start, today);
      onClose();
    } catch (error) {
      showError(error, 'Wochendienst speichern');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form noValidate onSubmit={(e) => void submit(e)} className="flex flex-col gap-5 px-4 pb-4">
      <SheetHeader className="px-0 pr-12 pb-0">
        <SheetTitle className="text-[19px] font-semibold">{t('cleaning.duty.title')}</SheetTitle>
        <SheetDescription>{t('cleaning.duty.hint')}</SheetDescription>
      </SheetHeader>
      <div className="flex min-h-11 items-center gap-3">
        <span className="min-w-0 flex-1">
          <label htmlFor={`${id}-active`} className="block font-medium">
            {t('cleaning.duty.active')}
          </label>
          <span id={`${id}-active-hint`} className="block text-sm text-muted-foreground">
            {t('cleaning.duty.activeHint')}
          </span>
        </span>
        <Switch id={`${id}-active`} aria-describedby={`${id}-active-hint`} checked={form.active} onCheckedChange={(active) => setForm((prev) => ({ ...prev, active }))} />
      </div>
      {form.active ? (
        <RotationFields
          id={id}
          members={members}
          rotation={form.members}
          onDuty={form.now}
          personLabel={t('cleaning.duty.now')}
          invalid={invalid}
          onChange={(next, now) => {
            setInvalid(false);
            setForm((prev) => ({ ...prev, members: next, now }));
          }}
        />
      ) : null}
      <p className="text-sm text-muted-foreground">{t('cleaning.duty.scope')}</p>
      <Button type="submit" disabled={busy} className="sm:ml-auto">
        {t('tasks.save')}
      </Button>
    </form>
  );
}
