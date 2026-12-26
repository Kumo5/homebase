import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { isAccountGone } from '@/shared/auth/auth';
import { CodeField } from '@/shared/auth/CodeField';
import { useAuth } from '@/shared/auth/AuthProvider';
import { secondFactorCount } from '@/shared/auth/secondFactor';
import { setLoginNotice } from '@/shared/auth/deviceCleanup';
import { countPending } from '@/shared/db/database';
import { reportError } from '@/shared/errors/errors';
import {
  deleteFailureText,
  deleteOwnAccount,
  loadDeletionOverview,
  mayHaveStarted,
  type DeleteFailure,
  type DeletionOverview,
} from '@/shared/household/deleteAccount';
import { t, type TextKey } from '@/shared/i18n';
import { useUnsaved } from '@/shared/lib/unsaved';
import { useData } from '@/shared/sync/DataProvider';
import { Button } from '@/shared/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/shared/ui/dialog';
import { FormField } from '@/shared/ui/form-field';
import { notify } from '@/shared/ui/notify';

/** So lange wartet der Dialog höchstens auf das Übertragen; danach zählt, was noch offen ist */
const SYNC_WAIT_MS = 20_000;

/** Konten mit einem Versuch, der etwas gelöscht haben kann (bleibt auch nach Schließen des Dialogs gemerkt) */
const startedFor = new Set<string>();

/**
 * „Konto löschen“ (Phase 7e): 1. Übersicht (was verschwindet, was bleibt, was sperrt), 2. Passwort und
 * „Endgültig löschen“. Vorher wird synchronisiert. Bricht das Löschen ab, sagt der Dialog, was der Stand ist,
 * und bietet einen neuen Versuch an. Solange gelöscht wird, lässt er sich nicht schließen.
 */
export function DeleteAccountDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const [busy, setBusy] = useState(false);
  return (
    <Dialog open={open} locked={busy} onOpenChange={onOpenChange}>
      <DialogContent showCloseButton={false} className="max-h-[calc(100dvh-2rem)] overflow-y-auto">
        {open ? <DeleteFlow busy={busy} setBusy={setBusy} /> : null}
      </DialogContent>
    </Dialog>
  );
}

function DeleteFlow({ busy, setBusy }: { busy: boolean; setBusy: (busy: boolean) => void }) {
  const id = useId();
  const { db, userId, email, syncNow, logout } = useData();
  const { expired } = useAuth();
  const [overview, setOverview] = useState<DeletionOverview | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [step, setStep] = useState<'overview' | 'password'>('overview');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [askCode, setAskCode] = useState(() => secondFactorCount() > 0);
  const [failure, setFailure] = useState<{ kind: DeleteFailure; text: string } | null>(null);
  /** Anzahl nicht übertragener Änderungen, vor denen gewarnt wird (null = noch nicht geprüft) */
  const [pending, setPending] = useState<number | null>(null);
  useUnsaved(step === 'password' ? { password, code } : null);

  const [syncing, setSyncing] = useState(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  function fail(kind: DeleteFailure) {
    const text = deleteFailureText(kind, startedFor.has(userId));
    if (mayHaveStarted(kind)) startedFor.add(userId);
    // Seite inzwischen verlassen (Zurück-Taste): trotzdem Bescheid geben
    if (!mounted.current) return notify.error(text);
    setFailure({ kind, text });
  }

  const leave = useCallback(async () => {
    startedFor.delete(userId);
    setLoginNotice('deleted');
    // Das Konto ist weg. Scheitert nur das Aufräumen hier, bleibt es vorgemerkt und der nächste Start holt es nach
    await logout().catch((error: unknown) => reportError(error, 'Aufräumen'));
  }, [logout, userId]);

  const load = useCallback(async () => {
    setLoadFailed(false);
    setOverview(null);
    try {
      const next = await loadDeletionOverview();
      // Nichts zu löschen und nichts, das bleibt: Ein früherer Versuch hat das Konto wohl schon gelöscht
      if (!next.delete.length && !next.keep.length && (await isAccountGone())) return await leave();
      setOverview(next);
    } catch (error) {
      reportError(error, 'Konto löschen');
      setLoadFailed(true);
    }
  }, [leave]);
  useEffect(() => void load(), [load]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || !password || (askCode && !code)) return;
    setBusy(true);
    setFailure(null);
    try {
      // Erst alles übertragen, damit in gemeinsamen Haushalten nichts verloren geht. Nur beim ersten Versuch:
      // Danach hat der Nutzer entschieden, oder das Konto ist womöglich schon weg
      if (!navigator.onLine) return fail('offline');
      if (pending === null) {
        setSyncing(true);
        await Promise.race([syncNow(), new Promise((resolve) => setTimeout(resolve, SYNC_WAIT_MS))]);
        setSyncing(false);
        const left = await countPending(db);
        setPending(left);
        // Seite während des Übertragens verlassen: nicht hinter dem Rücken des Nutzers löschen
        if (left > 0 || !mounted.current) return;
      }
      const result = await deleteOwnAccount(password, code.replace(/\s/g, ''));
      if (result === 'deleted') return await leave();
      fail(result);
      if (result === 'wrong_password') setPassword('');
      if (result === 'code_required') setAskCode(true);
      if (result === 'wrong_code') setCode('');
      if (result === 'last_owner') {
        setStep('overview');
        await load();
      }
    } catch (error) {
      reportError(error, 'Konto löschen');
      fail('no_answer');
    } finally {
      setSyncing(false);
      setBusy(false);
    }
  }

  if (step === 'overview') {
    const blocked = Boolean(overview?.blocked.length);
    return (
      <div className="flex min-w-0 flex-col gap-5">
        <DialogHeader>
          <DialogTitle>{t('deleteAccount.title')}</DialogTitle>
          <DialogDescription>{t('deleteAccount.intro')}</DialogDescription>
        </DialogHeader>

        {failure ? <Problem text={failure.text} /> : null}
        {loadFailed ? (
          <Problem text={expired ? deleteFailureText('not_signed_in', startedFor.has(userId)) : t('deleteAccount.loadFailed')} />
        ) : !overview ? (
          <p role="status" className="text-muted-foreground">
            {t('deleteAccount.loading')}
          </p>
        ) : blocked ? (
          <Names title="deleteAccount.blocked" names={overview.blocked} hint="deleteAccount.blockedHint" />
        ) : (
          <>
            {overview.delete.length ? (
              <Names title="deleteAccount.delete" names={overview.delete} hint="deleteAccount.deleteHint" />
            ) : null}
            {overview.keep.length ? (
              <Names title="deleteAccount.keep" names={overview.keep} hint="deleteAccount.keepHint" />
            ) : null}
            <p className="text-[15px]">{t('deleteAccount.account')}</p>
            <p className="text-[15px] text-muted-foreground">{t('deleteAccount.exportHint')}</p>
          </>
        )}

        <DialogFooter>
          <DialogClose asChild>
            <Button variant="outline">{t(blocked ? 'common.close' : 'common.cancel')}</Button>
          </DialogClose>
          {loadFailed ? (
            <Button onClick={() => void load()}>{t('deleteAccount.retry')}</Button>
          ) : blocked ? null : (
            <Button
              variant="destructive"
              disabled={!overview}
              onClick={() => {
                setFailure(null);
                setStep('password');
              }}
            >
              {t('deleteAccount.next')}
            </Button>
          )}
        </DialogFooter>
      </div>
    );
  }

  const warnPending = pending !== null && pending > 0;
  const wrongPassword = failure?.kind === 'wrong_password';
  const codeProblem = failure?.kind === 'wrong_code' || failure?.kind === 'code_required';
  const inField = wrongPassword || codeProblem;
  return (
    <form noValidate onSubmit={(e) => void submit(e)} className="flex min-w-0 flex-col gap-5" aria-busy={busy}>
      <DialogHeader>
        <DialogTitle>{t('deleteAccount.passwordTitle')}</DialogTitle>
        <DialogDescription className="wrap-anywhere">
          {t('deleteAccount.passwordIntro', { email: email ?? '' })}
        </DialogDescription>
      </DialogHeader>

      {/* damit Passwort-Manager das richtige Konto vorschlagen */}
      <input type="text" name="username" autoComplete="username" value={email ?? ''} readOnly hidden />
      <FormField
        id={`${id}-password`}
        type="password"
        autoComplete="current-password"
        autoFocus
        label={t('auth.password')}
        value={password}
        disabled={busy}
        maxLength={200}
        onChange={(e) => setPassword(e.target.value)}
        error={wrongPassword ? failure.text : undefined}
      />
      {askCode ? (
        <CodeField id={`${id}-code`} value={code} disabled={busy} onChange={(e) => setCode(e.target.value)} error={codeProblem ? failure.text : undefined} />
      ) : null}

      {busy ? (
        <p role="status" className="text-[15px] text-muted-foreground">
          {t(syncing ? 'deleteAccount.syncing' : 'deleteAccount.busy')}
        </p>
      ) : failure && !inField ? (
        <Problem text={failure.text} />
      ) : warnPending ? (
        <Problem text={t('deleteAccount.pending', { count: pending })} />
      ) : null}

      <DialogFooter>
        <DialogClose asChild>
          <Button type="button" variant="outline" disabled={busy}>
            {t('common.cancel')}
          </Button>
        </DialogClose>
        <Button type="submit" variant="destructive" disabled={busy || !password || (askCode && !code)}>
          {t(
            failure && !inField
              ? 'deleteAccount.retry'
              : warnPending
                ? 'deleteAccount.confirmAnyway'
                : 'deleteAccount.confirm',
          )}
        </Button>
      </DialogFooter>
    </form>
  );
}

function Problem({ text }: { text: string }) {
  return (
    <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2.5 text-[15px] text-destructive">
      {text}
    </p>
  );
}

function Names({ title, names, hint }: { title: TextKey; names: string[]; hint: TextKey }) {
  return (
    <section className="flex flex-col gap-1">
      <h3 className="font-semibold">{t(title)}</h3>
      <ul className="list-disc pl-5 wrap-anywhere">
        {names.map((name, i) => (
          <li key={i}>{name}</li>
        ))}
      </ul>
      <p className="text-[15px] text-muted-foreground">{t(hint)}</p>
    </section>
  );
}
