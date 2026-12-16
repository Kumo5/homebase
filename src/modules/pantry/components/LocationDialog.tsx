import { useId, useState, type FormEvent } from 'react';
import { Trash2 } from 'lucide-react';
import { t } from '@/shared/i18n';
import { Button } from '@/shared/ui/button';
import { Dialog, DialogClose, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/shared/ui/dialog';
import { FormField } from '@/shared/ui/form-field';
import { LOCATION_NAME_MAX, type LocationRow } from '../data/tables';

/** Dialog „Neuer Lagerort“ bzw. „Lagerort bearbeiten“: Name, ggf. löschen */
export function LocationDialog({
  open,
  location,
  isDuplicate,
  onOpenChange,
  onSubmit,
  onDelete,
}: {
  open: boolean;
  /** null = neu anlegen */
  location: LocationRow | null;
  isDuplicate: (name: string) => boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: (name: string) => Promise<void>;
  onDelete: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        {open ? (
          <LocationForm
            key={location?.id ?? 'neu'}
            location={location}
            isDuplicate={isDuplicate}
            onSubmit={onSubmit}
            onDelete={onDelete}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function LocationForm({
  location,
  isDuplicate,
  onSubmit,
  onDelete,
}: {
  location: LocationRow | null;
  isDuplicate: (name: string) => boolean;
  onSubmit: (name: string) => Promise<void>;
  onDelete: () => void;
}) {
  const id = useId();
  const [name, setName] = useState(location?.name ?? '');
  const [error, setError] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!name.trim()) return setError(t('validation.required'));
    if (isDuplicate(name)) return setError(t('pantry.locations.duplicate'));
    setBusy(true);
    try {
      await onSubmit(name);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-5">
      <DialogHeader>
        <DialogTitle>{location ? t('pantry.locations.editTitle') : t('pantry.locations.new')}</DialogTitle>
      </DialogHeader>
      <FormField
        id={`${id}-name`}
        label={t('pantry.locations.name')}
        placeholder={t('pantry.locations.namePlaceholder')}
        value={name}
        maxLength={LOCATION_NAME_MAX}
        autoComplete="off"
        error={error}
        onChange={(e) => {
          setName(e.target.value);
          setError(undefined);
        }}
      />
      <DialogFooter className="gap-2 sm:justify-between">
        {location ? (
          <Button type="button" variant="ghost" className="text-destructive" onClick={onDelete}>
            <Trash2 />
            {t('pantry.locations.delete')}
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
            {location ? t('pantry.locations.save') : t('pantry.locations.create')}
          </Button>
        </div>
      </DialogFooter>
    </form>
  );
}
