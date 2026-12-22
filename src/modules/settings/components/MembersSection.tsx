import { useCallback, useEffect, useId, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import { Ellipsis, KeyRound, LogOut, Pencil, UserPlus, UserMinus } from 'lucide-react';
import { notify } from '@/shared/ui/notify';
import { hasPrivateRows } from '@/shared/db/exportData';
import { householdMembers, type HouseholdMember } from '@/shared/household/households';
import {
  MEMBER_NAME_MAX,
  inviteErrorMessage,
  leaveHousehold,
  loadOpenInvitations,
  removeMember,
  revokeInvitation,
  setDisplayName,
  setMemberRole,
  type OpenInvitation,
} from '@/shared/household/invitations';
import type { HouseholdRole } from '@/shared/household/tables';
import { t } from '@/shared/i18n';
import { formatDateTime } from '@/shared/i18n/format';
import { useData } from '@/shared/sync/DataProvider';
import { Button } from '@/shared/ui/button';
import { ConfirmDialog } from '@/shared/ui/confirm-dialog';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/shared/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/shared/ui/dropdown-menu';
import { FormField } from '@/shared/ui/form-field';
import { InviteDialog } from './InviteDialog';

const ROLES: HouseholdRole[] = ['owner', 'member', 'guest'];

/**
 * Einstellungen → Mitglieder des aktiven Haushalts (Phase 7c): wer dabei ist, mit welcher Rolle; Eigentümer
 * laden ein, ändern Rollen und entfernen Mitglieder. Jeder ändert seinen eigenen Namen und kann austreten.
 * Alles nur online über die geprüften Datenbank-Funktionen (Migration 0012).
 */
export function MembersSection() {
  const { db, tables, userId, householdId, households, role, switchHousehold, syncNow } = useData();
  const household = households.find((h) => h.id === householdId);
  const members = useLiveQuery(() => householdMembers(db, householdId, userId), [db, householdId, userId]);
  const isOwner = role === 'owner';
  const [inviteOpen, setInviteOpen] = useState(false);
  const [nameOpen, setNameOpen] = useState(false);
  const [toRemove, setToRemove] = useState<HouseholdMember | null>(null);
  const [leaveOpen, setLeaveOpen] = useState(false);
  const hasPrivate = useLiveQuery(() => hasPrivateRows(db, tables, householdId), [db, tables, householdId]);
  const [invitations, setInvitations] = useState<OpenInvitation[] | 'error' | null>(null);

  // Nur von Rolle und Art des Haushalts abhängig: Nach jedem Sync entsteht ein neues Haushalts-Objekt,
  // das soll die Liste nicht jedes Mal neu laden
  const shared = household !== undefined && !household.personal;
  const refreshInvitations = useCallback(() => {
    if (!isOwner || !shared) return;
    loadOpenInvitations(householdId)
      .then(setInvitations)
      .catch(() => setInvitations('error'));
  }, [isOwner, shared, householdId]);

  useEffect(() => {
    setInvitations(null);
    refreshInvitations();
  }, [refreshInvitations]);

  if (!household) return null;

  if (household.personal) {
    return (
      <div className="flex flex-col gap-3">
        <p className="text-muted-foreground">{t('members.personal')}</p>
        <JoinLink />
      </div>
    );
  }

  const nameOf = (m: HouseholdMember) => {
    if (m.former) return t('members.former');
    const name = m.name ?? t('members.unnamed');
    return m.isMe ? t('members.youSuffix', { name }) : name;
  };
  const me = members?.find((m) => m.isMe);

  async function changeRole(member: HouseholdMember, next: HouseholdRole) {
    try {
      await setMemberRole(member.id, next);
      await syncNow();
      notify.info(t('members.roleChanged', { name: member.name ?? t('members.unnamed'), role: t(`households.role.${next}`) }));
    } catch (error) {
      notify.error(inviteErrorMessage(error));
    }
  }

  async function confirmRemove() {
    const member = toRemove;
    if (!member) return;
    try {
      await removeMember(member.id);
      await syncNow();
      notify.info(t('members.removed', { name: member.name ?? t('members.unnamed') }));
    } catch (error) {
      notify.error(inviteErrorMessage(error));
    } finally {
      setToRemove(null);
    }
  }

  async function confirmLeave() {
    const current = household;
    if (!current) return;
    try {
      await leaveHousehold(current.id);
      // Erst nach dem Austritt wechseln: Schlägt er fehl, bleibst du, wo du warst
      const personal = households.find((h) => h.personal);
      if (personal) switchHousehold(personal.id);
      await syncNow();
      notify.info(t('members.left', { name: current.name }));
    } catch (error) {
      notify.error(inviteErrorMessage(error));
    } finally {
      setLeaveOpen(false);
    }
  }

  async function revoke(invitation: OpenInvitation) {
    try {
      await revokeInvitation(invitation.id);
      notify.info(t('invite.revoked'));
    } catch (error) {
      notify.error(inviteErrorMessage(error));
    } finally {
      refreshInvitations();
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
        {(members ?? []).map((m) => (
          <li key={m.id} className="flex min-h-16 items-center gap-3 px-4 py-2">
            <div className="flex min-w-0 flex-1 flex-col">
              <span className="font-medium [overflow-wrap:anywhere]">{nameOf(m)}</span>
              <span className="text-sm text-muted-foreground">
                {m.former ? t('members.formerHint') : `${t(`households.role.${m.role}`)}: ${t(`members.roleHelp.${m.role}`)}`}
              </span>
              {m.nameMissing ? <span className="text-sm text-prio-orange">{t('members.nameMissing')}</span> : null}
            </div>
            {isOwner && !m.isMe && !m.former ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="icon" aria-label={t('members.actionsLabel', { name: nameOf(m) })}>
                    <Ellipsis aria-hidden />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  {ROLES.filter((r) => r !== m.role).map((r) => (
                    <DropdownMenuItem key={r} onSelect={() => void changeRole(m, r)}>
                      {t('members.makeRole', { role: t(`households.role.${r}`) })}
                    </DropdownMenuItem>
                  ))}
                  <DropdownMenuSeparator />
                  <DropdownMenuItem variant="destructive" onSelect={() => setToRemove(m)}>
                    <UserMinus />
                    {t('members.remove')}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            ) : null}
          </li>
        ))}
      </ul>

      <div className="flex flex-wrap gap-2">
        {isOwner ? (
          <Button onClick={() => setInviteOpen(true)}>
            <UserPlus />
            {t('invite.button')}
          </Button>
        ) : null}
        <Button variant="outline" onClick={() => setNameOpen(true)}>
          <Pencil />
          {t('members.myNameEdit')}
        </Button>
        <Button variant="outline" className="text-destructive" onClick={() => setLeaveOpen(true)}>
          <LogOut />
          {t('members.leave')}
        </Button>
      </div>

      {isOwner ? (
        <div className="flex flex-col gap-2">
          <h3 className="font-semibold">{t('invite.open.title')}</h3>
          {invitations === 'error' ? (
            <p className="text-sm text-muted-foreground">{t('invite.loadFailed')}</p>
          ) : invitations && invitations.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('invite.open.empty')}</p>
          ) : invitations ? (
            <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
              {invitations.map((inv) => {
                const label = inv.label ?? t('invite.noLabel');
                return (
                  <li key={inv.id} className="flex min-h-16 items-center gap-3 px-4 py-2">
                    <div className="flex min-w-0 flex-1 flex-col">
                      <span className="font-medium [overflow-wrap:anywhere]">{label}</span>
                      <span className="text-sm text-muted-foreground">
                        {t('invite.open.details', {
                          role: t(`households.role.${inv.role}`),
                          date: formatDateTime(new Date(inv.expires_at)),
                        })}
                      </span>
                    </div>
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-11"
                      aria-label={t('invite.revokeLabel', { label })}
                      onClick={() => void revoke(inv)}
                    >
                      {t('invite.revoke')}
                    </Button>
                  </li>
                );
              })}
            </ul>
          ) : null}
        </div>
      ) : null}

      <p className="text-sm text-muted-foreground">{t('members.onlineHint')}</p>
      <JoinLink />

      <InviteDialog
        open={inviteOpen}
        householdId={householdId}
        householdName={household.name}
        onOpenChange={setInviteOpen}
        onCreated={refreshInvitations}
      />
      <NameDialog
        open={nameOpen}
        householdName={household.name}
        initial={me?.name ?? ''}
        onOpenChange={setNameOpen}
        onSubmit={async (name) => {
          await setDisplayName(householdId, name);
          await syncNow();
          setNameOpen(false);
        }}
      />
      <ConfirmDialog
        open={toRemove !== null}
        onOpenChange={(open) => !open && setToRemove(null)}
        title={t('members.removeConfirm.title', { name: toRemove?.name ?? t('members.unnamed') })}
        description={t('members.removeConfirm.text', { name: toRemove?.name ?? t('members.unnamed') })}
        confirmLabel={t('members.removeConfirm.confirm')}
        destructive
        onConfirm={() => void confirmRemove()}
      />
      <ConfirmDialog
        open={leaveOpen}
        onOpenChange={setLeaveOpen}
        title={t('members.leaveConfirm.title', { name: household.name })}
        description={hasPrivate ? `${t('members.leaveConfirm.text')} ${t('members.leaveConfirm.private')}` : t('members.leaveConfirm.text')}
        confirmLabel={t('members.leaveConfirm.confirm')}
        destructive
        onConfirm={() => void confirmLeave()}
      />
    </div>
  );
}

function JoinLink() {
  return (
    <div>
      <Button asChild variant="outline">
        <Link to="/haushalt-beitreten">
          <KeyRound />
          {t('invite.enterCode')}
        </Link>
      </Button>
    </div>
  );
}

function NameDialog({
  open,
  householdName,
  initial,
  onOpenChange,
  onSubmit,
}: {
  open: boolean;
  householdName: string;
  initial: string;
  onOpenChange: (open: boolean) => void;
  onSubmit: (name: string) => Promise<void>;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        {open ? <NameForm householdName={householdName} initial={initial} onSubmit={onSubmit} /> : null}
      </DialogContent>
    </Dialog>
  );
}

function NameForm({
  householdName,
  initial,
  onSubmit,
}: {
  householdName: string;
  initial: string;
  onSubmit: (name: string) => Promise<void>;
}) {
  const id = useId();
  const [name, setName] = useState(initial);
  const [error, setError] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!name.trim()) return setError(t('validation.required'));
    setBusy(true);
    try {
      await onSubmit(name);
    } catch (e) {
      setError(inviteErrorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-5">
      <DialogHeader>
        <DialogTitle>{t('members.myNameTitle', { name: householdName })}</DialogTitle>
        <DialogDescription>{t('members.myNameHint')}</DialogDescription>
      </DialogHeader>
      <FormField
        id={`${id}-name`}
        label={t('join.name')}
        value={name}
        maxLength={MEMBER_NAME_MAX}
        autoComplete="nickname"
        error={error}
        onChange={(e) => {
          setName(e.target.value);
          setError(undefined);
        }}
      />
      <DialogFooter className="gap-2">
        <DialogClose asChild>
          <Button type="button" variant="outline">
            {t('common.cancel')}
          </Button>
        </DialogClose>
        <Button type="submit" disabled={busy}>
          {t('households.save')}
        </Button>
      </DialogFooter>
    </form>
  );
}
