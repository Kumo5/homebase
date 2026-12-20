import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { notify } from '@/shared/ui/notify';
import {
  MEMBER_NAME_MAX,
  acceptInvitation,
  clearPendingInvite,
  formatInviteCode,
  inviteErrorMessage,
  isInviteCodeShape,
  readPendingInvite,
  takePendingSignupName,
} from '@/shared/household/invitations';
import { resetFoundationCursors } from '@/shared/household/purge';
import { t } from '@/shared/i18n';
import { useData } from '@/shared/sync/DataProvider';
import { Button } from '@/shared/ui/button';
import { FormField } from '@/shared/ui/form-field';
import { PageHeader } from '@/shared/ui/page-header';

/**
 * Haushalt beitreten (Phase 7b): mit einem Einladungscode, angemeldet. Kommt der Code aus einem Link
 * (auch nach Anmelden oder neuem Konto), ist er schon eingetragen; nach einem neuen Konto geht es von selbst weiter.
 */
export default function JoinHouseholdPage() {
  const id = useId();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const { db, userId, syncNow, switchHousehold } = useData();
  const [code, setCode] = useState(() => formatInviteCode(params.get('code') ?? readPendingInvite() ?? ''));
  const [name, setName] = useState('');
  const [errors, setErrors] = useState<{ code?: string; name?: string; form?: string }>({});
  const [busy, setBusy] = useState(false);
  const started = useRef(false);

  async function join(codeValue: string, nameValue: string, afterSignup: boolean) {
    setBusy(true);
    setErrors({});
    try {
      const result = await acceptInvitation(codeValue, nameValue);
      clearPendingInvite();
      // Haushalt und die anderen Mitglieder sind älter als der Sync-Stand: einmal komplett neu laden
      await resetFoundationCursors(db);
      await syncNow();
      const arrived = await db.rows('households').get(result.householdId);
      const message =
        arrived && !arrived.deleted_at
          ? result.alreadyMember && !afterSignup
            ? 'join.already'
            : 'join.joined'
          : 'join.later';
      if (arrived && !arrived.deleted_at) switchHousehold(result.householdId);
      notify.info(t(message, { name: result.householdName }));
      navigate('/', { replace: true });
    } catch (error) {
      setErrors({ form: inviteErrorMessage(error) });
    } finally {
      setBusy(false);
    }
  }

  // Vorschlag für den Namen: der Name aus dem Profil (nur für dich sichtbar, bis du beitrittst)
  useEffect(() => {
    let cancelled = false;
    void db.rows('profiles').get(userId).then((profile) => {
      if (!cancelled && typeof profile?.display_name === 'string') setName((n) => n || String(profile.display_name));
    });
    return () => {
      cancelled = true;
    };
  }, [db, userId]);

  // Gerade über die Einladung ein Konto angelegt: Die Serverfunktion hat dich schon eingetragen, also direkt weiter
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const signupName = takePendingSignupName();
    const pending = readPendingInvite();
    // Der Code steht jetzt im Feld und in der Adresse (übersteht Neuladen); gemerkt bleibt er nicht,
    // sonst führt jeder Seitenwechsel wieder hierher
    if (pending && !params.get('code')) setParams({ code: formatInviteCode(pending) }, { replace: true });
    clearPendingInvite();
    if (signupName && pending) void join(pending, signupName, true);
    // bewusst nur beim ersten Anzeigen
  }, []);

  function submit(event: FormEvent) {
    event.preventDefault();
    const next: typeof errors = {};
    if (!isInviteCodeShape(code)) next.code = t('invite.error.invalid_code');
    if (!name.trim() || name.trim().length > MEMBER_NAME_MAX) next.name = t('invite.error.invalid_name');
    if (next.code || next.name) return setErrors(next);
    void join(code, name, false);
  }

  return (
    <>
      <PageHeader title={t('join.title')} />
      <form noValidate onSubmit={submit} className="flex max-w-md flex-col gap-5" aria-busy={busy}>
        <p className="text-muted-foreground">{t('join.intro')}</p>
        <FormField
          id={`${id}-code`}
          label={t('join.code')}
          value={code}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          className="tracking-[0.06em] tabular"
          error={errors.code}
          onChange={(e) => {
            setCode(e.target.value.toUpperCase());
            setErrors((er) => ({ ...er, code: undefined, form: undefined }));
          }}
        />
        <FormField
          id={`${id}-name`}
          label={t('join.name')}
          hint={t('join.nameHint')}
          value={name}
          maxLength={MEMBER_NAME_MAX}
          autoComplete="nickname"
          error={errors.name}
          onChange={(e) => {
            setName(e.target.value);
            setErrors((er) => ({ ...er, name: undefined, form: undefined }));
          }}
        />
        {errors.form ? (
          <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2.5 text-[15px] text-destructive">
            {errors.form}
          </p>
        ) : null}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={busy}>
            {busy ? t('join.submitting') : t('join.submit')}
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              clearPendingInvite();
              navigate('/', { replace: true });
            }}
          >
            {t('join.cancel')}
          </Button>
        </div>
      </form>
    </>
  );
}
