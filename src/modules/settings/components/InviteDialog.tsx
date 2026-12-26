import { useId, useState, type FormEvent } from 'react';
import { Copy, Share2 } from 'lucide-react';
import { notify } from '@/shared/ui/notify';
import { selectClass } from '@/shared/catalog/ItemFields';
import {
  DEFAULT_INVITE_DAYS,
  INVITE_DAYS,
  INVITE_LABEL_MAX,
  INVITE_ROLES,
  createInvitation,
  formatInviteCode,
  inviteErrorMessage,
  inviteLink,
  shareMessage,
  type CreatedInvitation,
  type InviteDays,
} from '@/shared/household/invitations';
import { t } from '@/shared/i18n';
import { useUnsaved } from '@/shared/lib/unsaved';
import { formatDateTime } from '@/shared/i18n/format';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/shared/ui/dialog';
import { FormField } from '@/shared/ui/form-field';
import { Label } from '@/shared/ui/label';

/**
 * „Jemanden einladen“ (Phase 7b): Rolle, Gültigkeit (1/7/30 Tage, Standard 7) und eine freiwillige Notiz.
 * Danach zeigt der Dialog Link und Code genau einmal (in der Datenbank liegt nur ein Hash).
 */
export function InviteDialog({
  open,
  householdId,
  householdName,
  onOpenChange,
  onCreated,
}: {
  open: boolean;
  householdId: string;
  householdName: string;
  onOpenChange: (open: boolean) => void;
  onCreated: () => void;
}) {
  // Solange die Einladung entsteht, bleibt das Fenster offen: Sonst sähe niemand ihren Code
  const [busy, setBusy] = useState(false);
  return (
    <Dialog open={open} locked={busy} onOpenChange={onOpenChange}>
      <DialogContent>
        {open ? <InviteFlow householdId={householdId} householdName={householdName} busy={busy} setBusy={setBusy} onCreated={onCreated} /> : null}
      </DialogContent>
    </Dialog>
  );
}

function InviteFlow({
  householdId,
  householdName,
  busy,
  setBusy,
  onCreated,
}: {
  householdId: string;
  householdName: string;
  busy: boolean;
  setBusy: (busy: boolean) => void;
  onCreated: () => void;
}) {
  const id = useId();
  const [role, setRole] = useState<(typeof INVITE_ROLES)[number]>('member');
  const [days, setDays] = useState<InviteDays>(DEFAULT_INVITE_DAYS);
  const [label, setLabel] = useState('');
  const [created, setCreated] = useState<CreatedInvitation | null>(null);
  useUnsaved(created ? null : { role, days, label });

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      setCreated(await createInvitation(householdId, role, days, label));
      onCreated();
    } catch (error) {
      notify.error(inviteErrorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  if (created) return <InviteResult invitation={created} householdName={householdName} />;

  return (
    <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-5">
      <DialogHeader>
        <DialogTitle>{t('invite.title', { name: householdName })}</DialogTitle>
        <DialogDescription>{t('members.onlineHint')}</DialogDescription>
      </DialogHeader>

      <fieldset className="flex flex-col gap-2">
        <legend className="pb-2 text-[15px] font-medium">{t('invite.role')}</legend>
        {INVITE_ROLES.map((r) => (
          <label
            key={r}
            className={cn(
              'flex min-h-14 cursor-pointer items-start gap-3 rounded-lg border px-3 py-2.5',
              role === r ? 'border-primary bg-primary/10' : 'border-border bg-card',
            )}
          >
            <input
              type="radio"
              name={`${id}-role`}
              value={r}
              checked={role === r}
              onChange={() => setRole(r)}
              className="mt-1 size-5 accent-[var(--primary)]"
            />
            <span className="flex flex-col">
              <span className="font-medium">{t(`households.role.${r}`)}</span>
              <span className="text-sm text-muted-foreground">{t(`members.roleHelp.${r}`)}</span>
            </span>
          </label>
        ))}
      </fieldset>

      <div className="flex flex-col gap-2">
        <Label htmlFor={`${id}-days`} className="text-[15px]">
          {t('invite.days')}
        </Label>
        <select
          id={`${id}-days`}
          value={days}
          onChange={(e) => setDays(Number(e.target.value) as InviteDays)}
          className={selectClass}
        >
          {INVITE_DAYS.map((d) => (
            <option key={d} value={d}>
              {t(`invite.days.${d}`)}
            </option>
          ))}
        </select>
      </div>

      <FormField
        id={`${id}-label`}
        label={t('invite.label')}
        placeholder={t('invite.labelPlaceholder')}
        value={label}
        maxLength={INVITE_LABEL_MAX}
        autoComplete="off"
        onChange={(e) => setLabel(e.target.value)}
      />

      <DialogFooter className="gap-2">
        <DialogClose asChild>
          <Button type="button" variant="outline">
            {t('common.cancel')}
          </Button>
        </DialogClose>
        <Button type="submit" disabled={busy}>
          {t('invite.create')}
        </Button>
      </DialogFooter>
    </form>
  );
}

async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    notify.info(t('invite.copied'));
  } catch {
    notify.error(t('invite.copyFailed'));
  }
}

function InviteResult({ invitation, householdName }: { invitation: CreatedInvitation; householdName: string }) {
  const id = useId();
  const code = formatInviteCode(invitation.code);
  const link = inviteLink(invitation.code);
  const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  async function share() {
    try {
      // Link im Text statt als eigene Adresse: So steht der Browser-Hinweis in jeder App sicher dahinter
      await navigator.share({
        title: t('invite.shareTitle'),
        text: shareMessage(householdName, code, link),
      });
    } catch {
      // abgebrochen: nichts zu tun
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <DialogHeader>
        <DialogTitle>{t('invite.ready.title')}</DialogTitle>
        <DialogDescription>
          {t('invite.ready.text', { date: formatDateTime(new Date(invitation.expires_at)) })}
        </DialogDescription>
      </DialogHeader>

      <div className="flex flex-col gap-2">
        <Label htmlFor={`${id}-code`} className="text-[15px]">
          {t('invite.code')}
        </Label>
        <output
          id={`${id}-code`}
          className="rounded-lg border border-border bg-muted px-4 py-3 text-center text-[24px] font-semibold tracking-[0.08em] tabular select-all"
        >
          {code}
        </output>
      </div>

      <div className="flex flex-col gap-2">
        <Label htmlFor={`${id}-link`} className="text-[15px]">
          {t('invite.link')}
        </Label>
        <input
          id={`${id}-link`}
          readOnly
          value={link}
          onFocus={(e) => e.currentTarget.select()}
          className={cn(selectClass, 'text-muted-foreground')}
        />
      </div>

      <div className="flex flex-wrap gap-2">
        {canShare ? (
          <Button onClick={() => void share()}>
            <Share2 />
            {t('invite.share')}
          </Button>
        ) : (
          // ohne Teilen-Menü (z. B. Firefox am PC): denselben Text samt Browser-Hinweis kopieren
          <Button onClick={() => void copy(shareMessage(householdName, code, link))}>
            <Copy />
            {t('invite.copyText')}
          </Button>
        )}
        <Button variant="outline" onClick={() => void copy(link)}>
          <Copy />
          {t('invite.copyLink')}
        </Button>
        <Button variant="outline" onClick={() => void copy(code)}>
          <Copy />
          {t('invite.copyCode')}
        </Button>
      </div>

      <DialogFooter>
        <DialogClose asChild>
          <Button variant={canShare ? 'outline' : 'default'}>{t('invite.done')}</Button>
        </DialogClose>
      </DialogFooter>
    </div>
  );
}
