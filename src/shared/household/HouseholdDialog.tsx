import { useId, useState, type FormEvent } from 'react';
import { Trash2 } from 'lucide-react';
import { t } from '@/shared/i18n';
import { useUnsaved } from '@/shared/lib/unsaved';
import { Button } from '@/shared/ui/button';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/shared/ui/dialog';
import { FormField } from '@/shared/ui/form-field';
import { HOUSEHOLD_NAME_MAX } from './actions';
import type { MyHousehold } from './households';

/** Dialog „Neuer Haushalt“ bzw. „Haushalt bearbeiten“ (Name, ggf. löschen) */
export function HouseholdDialog({
  open,
  household,
  isDuplicate,
  onOpenChange,
  onSubmit,
  onDelete,
}: {
  open: boolean;
  /** null = neu anlegen */
  household: MyHousehold | null;
  isDuplicate: (name: string) => boolean;
  onOpenChange: (open: boolean) => void;
  /** newId: einmal je Dialog erzeugt, damit Wiederholen keinen zweiten Haushalt anlegt */
  onSubmit: (name: string, newId: string) => Promise<void>;
  onDelete: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        {open ? (
          <HouseholdForm
            key={household?.id ?? 'neu'}
            household={household}
            isDuplicate={isDuplicate}
            onSubmit={onSubmit}
            onDelete={onDelete}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function HouseholdForm({
  household,
  isDuplicate,
  onSubmit,
  onDelete,
}: {
  household: MyHousehold | null;
  isDuplicate: (name: string) => boolean;
  onSubmit: (name: string, newId: string) => Promise<void>;
  onDelete: () => void;
}) {
  const id = useId();
  const [newId] = useState(() => crypto.randomUUID());
  const [name, setName] = useState(household?.name ?? '');
  const [error, setError] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  useUnsaved(name);
  const canDelete = household && !household.personal && household.role === 'owner';

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!name.trim()) return setError(t('validation.required'));
    if (isDuplicate(name)) return setError(t('households.duplicate'));
    setBusy(true);
    try {
      await onSubmit(name, newId);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-5">
      <DialogHeader>
        <DialogTitle>{household ? t('households.editTitle') : t('households.new')}</DialogTitle>
        <DialogDescription>
          {household?.personal ? t('households.personalHint') : t('households.onlineHint')}
        </DialogDescription>
      </DialogHeader>
      <FormField
        id={`${id}-name`}
        label={t('households.name')}
        placeholder={t('households.namePlaceholder')}
        value={name}
        maxLength={HOUSEHOLD_NAME_MAX}
        autoComplete="off"
        error={error}
        onChange={(e) => {
          setName(e.target.value);
          setError(undefined);
        }}
      />
      <DialogFooter className="gap-2 sm:justify-between">
        {canDelete ? (
          <Button type="button" variant="ghost" className="text-destructive" onClick={onDelete}>
            <Trash2 />
            {t('households.delete')}
          </Button>
        ) : (
          <span className="hidden sm:block" />
        )}
        <div className="flex flex-col-reverse gap-2 sm:flex-row">
          <DialogClose asChild>
            <Button type="button" variant="outline">
              {t('common.cancel')}
            </Button>
          </DialogClose>
          <Button type="submit" disabled={busy}>
            {household ? t('households.save') : t('households.create')}
          </Button>
        </div>
      </DialogFooter>
    </form>
  );
}
