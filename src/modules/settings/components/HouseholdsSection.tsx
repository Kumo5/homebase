import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Check, House, KeyRound, Lock, Pencil, Plus, UserPlus, Users } from 'lucide-react';
import { useNavigate } from 'react-router';
import { notify } from '@/shared/ui/notify';
import { createHousehold, deleteHousehold, householdErrorMessage, renameHousehold } from '@/shared/household/actions';
import { rememberCleanup } from '@/shared/household/cleanHousehold';
import { HouseholdDialog } from '@/shared/household/HouseholdDialog';
import { householdMembers, type MyHousehold } from '@/shared/household/households';
import { t } from '@/shared/i18n';
import { useData } from '@/shared/sync/DataProvider';
import { Button } from '@/shared/ui/button';
import { ConfirmDialog } from '@/shared/ui/confirm-dialog';
import { HolidayRow } from './HolidayRow';
import { InviteDialog } from './InviteDialog';
import { MembersSection } from './MembersSection';
import { SettingsRow, SettingsSheetRow } from './SettingsGroup';

/** Einstellungen → Haushalte & Mitglieder: Liste, wechseln, anlegen, umbenennen, löschen, Mitglieder, einladen, beitreten. */
export function HouseholdsSection() {
  const { db, userId, role, households, householdId, switchHousehold, syncNow } = useData();
  const navigate = useNavigate();
  const active = households.find((h) => h.id === householdId);
  const members = useLiveQuery(() => householdMembers(db, householdId, userId), [db, householdId, userId]);
  const memberNames = (members ?? [])
    .filter((m) => !m.former)
    .map((m) => {
      const name = m.name ?? t('members.unnamed');
      return m.isMe ? t('members.youSuffix', { name }) : name;
    });
  const [inviteOpen, setInviteOpen] = useState(false);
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
      } else {
        await createHousehold(newId, name);
        await syncNow();
        // Nur wechseln, wenn er schon auf dem Gerät ist (sonst später ein unerwarteter Sprung)
        const arrived = await db.rows('households').get(newId);
        if (arrived && !arrived.deleted_at) {
          switchHousehold(newId);
          notify.info(t('households.created', { name: name.trim() }));
        } else {
          notify.info(t('households.createdLater', { name: name.trim() }));
        }
      }
      setDialog({ open: false, household: null });
    } catch (error) {
      notify.error(householdErrorMessage(error));
    }
  }

  async function confirmDelete() {
    const household = toDelete;
    if (!household) return;
    try {
      await rememberCleanup(db, household.id);
      await deleteHousehold(household);
      // Erst nach dem Löschen wechseln: Schlägt es fehl, bleibst du, wo du warst
      const personal = households.find((h) => h.personal);
      if (household.id === householdId && personal) switchHousehold(personal.id);
      await syncNow();
      notify.info(t('households.deleted', { name: household.name }));
    } catch (error) {
      notify.error(householdErrorMessage(error));
    } finally {
      setToDelete(null);
    }
  }

  return (
    <>
      {households.map((h) => {
        const isActive = h.id === householdId;
        const canEdit = h.role === 'owner';
        return (
          <SettingsRow
            key={h.id}
            icon={h.personal ? Lock : House}
            title={h.name}
            text={h.personal ? t('households.personal') : t(`households.role.${h.role}`)}
            end={
              <>
                {isActive ? (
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
                      notify.info(t('households.switched', { name: h.name }));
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
              </>
            }
          />
        );
      })}
      {active && !active.personal ? (
        <>
          <SettingsSheetRow
            // Eigener Name je Haushalt: Nach einem Austritt öffnet sich nicht das Blatt eines anderen
            name={`members-${active.id}`}
            icon={Users}
            title={t('settings.members.of', { name: active.name })}
            text={memberNames.join(', ')}
          >
            <MembersSection />
          </SettingsSheetRow>
          {role === 'owner' ? <SettingsRow icon={UserPlus} title={t('invite.button')} onClick={() => setInviteOpen(true)} /> : null}
        </>
      ) : null}
      {active ? <HolidayRow key={active.id} household={active} /> : null}
      <SettingsRow icon={Plus} title={t('households.new')} onClick={() => setDialog({ open: true, household: null })} />
      <SettingsRow icon={KeyRound} title={t('invite.enterCode')} onClick={() => void navigate('/haushalt-beitreten')} />
      {active?.personal ? <p className="px-4 py-3 text-sm text-muted-foreground">{t('members.personal')}</p> : null}
      {active ? (
        <InviteDialog open={inviteOpen} householdId={active.id} householdName={active.name} onOpenChange={setInviteOpen} onCreated={() => undefined} />
      ) : null}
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
    </>
  );
}
