import { useState } from 'react';
import { Check, Pencil, Plus } from 'lucide-react';
import { toast } from 'sonner';
import { createHousehold, deleteHousehold, householdErrorMessage, renameHousehold } from '@/shared/household/actions';
import { HouseholdDialog } from '@/shared/household/HouseholdDialog';
import type { MyHousehold } from '@/shared/household/households';
import { t } from '@/shared/i18n';
import { useData } from '@/shared/sync/DataProvider';
import { Button } from '@/shared/ui/button';
import { ConfirmDialog } from '@/shared/ui/confirm-dialog';

/** Einstellungen → Haushalte (Phase 7a): Liste, wechseln, anlegen, umbenennen, löschen. */
export function HouseholdsSection() {
  const { db, households, householdId, switchHousehold, syncNow } = useData();
  const [dialog, setDialog] = useState<{ open: boolean; household: MyHousehold | null }>({ open: false, household: null });
  const [toDelete, setToDelete] = useState<MyHousehold | null>(null);

  const isDuplicate = (name: string) =>
    households.some(
      (h) => h.id !== dialog.household?.id && h.name.trim().toLocaleLowerCase('de') === name.trim().toLocaleLowerCase('de'),
    );

  async function submit(name: string, newId: string) {
    try {
      const current = dialog.household;
      if (current) {
        await renameHousehold(db, current, name);
        void syncNow();
        toast(t('households.renamed'));
      } else {
        await createHousehold(newId, name);
        await syncNow();
        // Nur wechseln, wenn er schon auf dem Gerät ist (sonst später ein unerwarteter Sprung)
        const arrived = await db.rows('households').get(newId);
        if (arrived && !arrived.deleted_at) {
          switchHousehold(newId);
          toast(t('households.created', { name: name.trim() }));
        } else {
          toast(t('households.createdLater', { name: name.trim() }));
        }
      }
      setDialog({ open: false, household: null });
    } catch (error) {
      toast.error(householdErrorMessage(error));
    }
  }

  async function confirmDelete() {
    const household = toDelete;
    if (!household) return;
    try {
      await deleteHousehold(household);
      // Erst nach dem Löschen wechseln: Schlägt es fehl, bleibst du, wo du warst
      const personal = households.find((h) => h.personal);
      if (household.id === householdId && personal) switchHousehold(personal.id);
      await syncNow();
      toast(t('households.deleted', { name: household.name }));
    } catch (error) {
      toast.error(householdErrorMessage(error));
    } finally {
      setToDelete(null);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
        {households.map((h) => {
          const active = h.id === householdId;
          const canEdit = h.role === 'owner';
          return (
            <li key={h.id} className="flex min-h-16 items-center gap-3 px-4 py-2">
              <div className="flex min-w-0 flex-1 flex-col">
                <span className="font-medium [overflow-wrap:anywhere]">{h.name}</span>
                <span className="text-sm text-muted-foreground">
                  {h.personal ? t('households.personal') : t(`households.role.${h.role}`)}
                </span>
              </div>
              {active ? (
                <span className="flex items-center gap-1 text-sm font-medium text-primary">
                  <Check className="size-4" aria-hidden />
                  {t('households.active')}
                </span>
              ) : (
                <Button
                  variant="outline"
                  size="sm"
                  className="h-11"
                  aria-label={t('households.switchToLabel', { name: h.name })}
                  onClick={() => {
                    switchHousehold(h.id);
                    toast(t('households.switched', { name: h.name }));
                  }}
                >
                  {t('households.switchTo')}
                </Button>
              )}
              {canEdit ? (
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={t('households.editLabel', { name: h.name })}
                  onClick={() => setDialog({ open: true, household: h })}
                >
                  <Pencil aria-hidden />
                </Button>
              ) : null}
            </li>
          );
        })}
      </ul>
      <p className="text-sm text-muted-foreground">{t('households.personalHint')}</p>
      <div>
        <Button variant="outline" onClick={() => setDialog({ open: true, household: null })}>
          <Plus data-icon="inline-start" aria-hidden />
          {t('households.new')}
        </Button>
      </div>
      <HouseholdDialog
        open={dialog.open}
        household={dialog.household}
        isDuplicate={isDuplicate}
        onOpenChange={(open) => setDialog((d) => ({ ...d, open }))}
        onSubmit={submit}
        onDelete={() => {
          setToDelete(dialog.household);
          setDialog((d) => ({ ...d, open: false }));
        }}
      />
      <ConfirmDialog
        open={toDelete !== null}
        onOpenChange={(open) => !open && setToDelete(null)}
        title={t('households.deleteConfirm.title', { name: toDelete?.name ?? '' })}
        description={t('households.deleteConfirm.text')}
        confirmLabel={t('households.deleteConfirm.confirm')}
        destructive
        onConfirm={() => void confirmDelete()}
      />
    </div>
  );
}
