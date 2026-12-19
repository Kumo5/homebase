import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { findDuplicateName } from '@/shared/catalog/manage';
import { reportError, toUserMessage } from '@/shared/errors/errors';
import { showImageToast } from '@/shared/files/imageToast';
import type { ImageDraft } from '@/shared/files/types';
import { t } from '@/shared/i18n';
import { useData } from '@/shared/sync/DataProvider';
import { SortableManager } from '@/shared/ui/sortable-manager';
import { LocationDialog } from '../components/LocationDialog';
import { locationIcon } from '../components/pantryStyle';
import { deleteLocation, reorderLocations, restoreLocation, saveLocation } from '../data/repository';
import type { LocationRow } from '../data/tables';

const UNDO_MS = 6000;

function showError(error: unknown, context: string) {
  reportError(error, context);
  toast.error(toUserMessage(error));
}

function run(task: Promise<unknown>, context: string) {
  task.catch((error: unknown) => showError(error, context));
}

/** Lagerorte verwalten: anlegen, umbenennen, sortieren, löschen (Posten erscheinen dann unter „Ohne Lagerort“) */
export function LocationsView({ locations, onBack }: { locations: LocationRow[]; onBack: () => void }) {
  const { db, userId, householdId } = useData();
  const [dialog, setDialog] = useState<{ open: boolean; location: LocationRow | null }>({ open: false, location: null });
  const rows = useMemo(
    () =>
      locations.map((l) => {
        const Icon = locationIcon(l.icon);
        return {
          id: l.id,
          name: l.name,
          leading: <Icon aria-hidden className="size-5 shrink-0 text-mod-pantry" />,
          editLabel: t('pantry.locations.edit', { name: l.name }),
        };
      }),
    [locations],
  );

  async function submit(name: string, image: ImageDraft) {
    try {
      const { location, imageChange } = await saveLocation(db, { userId, householdId }, dialog.location, name, image);
      setDialog({ open: false, location: null });
      showImageToast(db, imageChange, location.name, UNDO_MS);
    } catch (error) {
      showError(error, 'Lagerort speichern');
    }
  }

  function remove() {
    const location = dialog.location;
    if (!location) return;
    setDialog({ open: false, location: null });
    run(
      deleteLocation(db, location.id).then(() =>
        toast(t('pantry.locations.deleted', { name: location.name }), {
          duration: UNDO_MS,
          action: { label: t('common.undo'), onClick: () => run(restoreLocation(db, location.id), 'Rückgängig') },
        }),
      ),
      'Lagerort löschen',
    );
  }

  return (
    <>
      <SortableManager
        backLabel={t('pantry.locations.back')}
        title={t('pantry.locations.title')}
        hint={t('pantry.locations.hint')}
        newLabel={t('pantry.locations.new')}
        empty={t('pantry.locations.empty')}
        rows={rows}
        onBack={onBack}
        onNew={() => setDialog({ open: true, location: null })}
        onEdit={(id) => setDialog({ open: true, location: locations.find((l) => l.id === id) ?? null })}
        onReorder={(ids) => run(reorderLocations(db, householdId, ids), 'Reihenfolge speichern')}
      />
      <LocationDialog
        open={dialog.open}
        location={dialog.location}
        isDuplicate={(name) => Boolean(findDuplicateName(locations, name, dialog.location?.id))}
        onOpenChange={(open) => !open && setDialog({ open: false, location: null })}
        onSubmit={submit}
        onDelete={remove}
      />
    </>
  );
}
