import { useId, useState, type FormEvent } from 'react';
import { t } from '@/shared/i18n';
import { useUnsaved } from '@/shared/lib/unsaved';
import { Button } from '@/shared/ui/button';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/shared/ui/dialog';
import { Label } from '@/shared/ui/label';
import type { LocationRow } from '../data/tables';
import { selectClass } from './MinimumFields';

/** Auswahlmodus: Lagerort für mehrere Posten wählen ('' = ohne Lagerort) */
export function MoveDialog({
  open,
  count,
  locations,
  initial,
  onClose,
  onConfirm,
}: {
  open: boolean;
  count: number;
  locations: readonly LocationRow[];
  initial: string;
  onClose: () => void;
  onConfirm: (locationId: string | null) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>{open ? <MoveForm count={count} locations={locations} initial={initial} onConfirm={onConfirm} /> : null}</DialogContent>
    </Dialog>
  );
}

function MoveForm({
  count,
  locations,
  initial,
  onConfirm,
}: {
  count: number;
  locations: readonly LocationRow[];
  initial: string;
  onConfirm: (locationId: string | null) => void;
}) {
  const id = useId();
  const [locationId, setLocationId] = useState(initial);
  useUnsaved(locationId);
  function submit(event: FormEvent) {
    event.preventDefault();
    onConfirm(locationId || null);
  }
  return (
    <form onSubmit={submit} className="flex flex-col gap-5">
      <DialogHeader>
        <DialogTitle>{t('pantry.select.moveTitle', { count })}</DialogTitle>
        <DialogDescription>{t('pantry.select.moveText')}</DialogDescription>
      </DialogHeader>
      <div className="flex flex-col gap-2">
        <Label htmlFor={`${id}-location`} className="text-[15px]">
          {t('pantry.stock.location')}
        </Label>
        <select id={`${id}-location`} value={locationId} onChange={(e) => setLocationId(e.target.value)} className={selectClass}>
          <option value="">{t('pantry.location.none')}</option>
          {locations.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
        </select>
      </div>
      <DialogFooter className="gap-2">
        <DialogClose asChild>
          <Button type="button" variant="outline">
            {t('common.cancel')}
          </Button>
        </DialogClose>
        <Button type="submit">{t('pantry.select.moveConfirm')}</Button>
      </DialogFooter>
    </form>
  );
}
